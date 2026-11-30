"""RESP2 gateway: private database and Pub/Sub namespace on one Redis server.

Redis ACLs are a second boundary: application users cannot SELECT, MOVE, COPY,
FLUSH, administer Redis, or publish/subscribe outside their channel namespace.
The gateway selects the database before authenticating as the restricted user.
"""
import asyncio
import contextlib
import hmac
import signal


class Simple(bytes):
    pass


class Error(bytes):
    pass


async def read(reader):
    line = await reader.readuntil(b"\r\n")
    kind, value = line[:1], line[1:-2]
    if kind == b"+":
        return Simple(value)
    if kind == b"-":
        return Error(value)
    if kind == b":":
        return int(value)
    if kind in (b"$", b"*"):
        size = int(value)
        if size == -1:
            return None
        if size < 0 or size > 512 * 1024 * 1024:
            raise ValueError("Invalid RESP length")
        if kind == b"$":
            data = await reader.readexactly(size + 2)
            if data[-2:] != b"\r\n":
                raise ValueError("Invalid RESP terminator")
            return data[:-2]
        if size > 1000000:
            raise ValueError("RESP array too large")
        return [await read(reader) for _ in range(size)]
    raise ValueError("Only RESP2 is supported")


def encode(value):
    if isinstance(value, Simple):
        return b"+" + value + b"\r\n"
    if isinstance(value, Error):
        return b"-" + value + b"\r\n"
    if value is None:
        return b"$-1\r\n"
    if isinstance(value, int):
        return b":" + str(value).encode() + b"\r\n"
    if isinstance(value, (list, tuple)):
        return b"*" + str(len(value)).encode() + b"\r\n" + b"".join(map(encode, value))
    if isinstance(value, str):
        value = value.encode()
    return b"$" + str(len(value)).encode() + b"\r\n" + value + b"\r\n"


async def command(reader, writer, *args):
    writer.write(encode(args))
    await writer.drain()
    reply = await read(reader)
    if isinstance(reply, Error):
        raise RuntimeError(reply.decode(errors="replace"))
    return reply


def translate(args, prefix):
    """Only transform channel arguments, never keys, patterns for keys, or data."""
    args = list(args)
    name = args[0].upper()
    if name in {b"SUBSCRIBE", b"PSUBSCRIBE", b"UNSUBSCRIBE", b"PUNSUBSCRIBE"}:
        args[1:] = [prefix + arg for arg in args[1:]]
    elif name == b"PUBLISH" and len(args) == 3:
        args[1] = prefix + args[1]
    elif name == b"PUBSUB":
        # Introspection is not required by the apps; denying it avoids exposing
        # counts/names from other worktrees and maintains simple reply handling.
        raise ValueError("PUBSUB introspection is unavailable through the gateway")
    elif name in {b"SSUBSCRIBE", b"SUNSUBSCRIBE", b"SPUBLISH", b"HELLO", b"RESET"}:
        raise ValueError("Command is unavailable through the RESP2 gateway")
    return args


def pubsub_reply(value, prefix):
    if not isinstance(value, list) or not value:
        return value
    positions = {
        b"message": (1,), b"pmessage": (1, 2), b"subscribe": (1,),
        b"psubscribe": (1,), b"unsubscribe": (1,), b"punsubscribe": (1,),
    }.get(value[0], ())
    for index in positions:
        if index < len(value) and isinstance(value[index], bytes) and value[index].startswith(prefix):
            value[index] = value[index][len(prefix):]
    return value


async def gateway(client_reader, client_writer, config):
    remote_writer = None
    tasks = []
    subscribed = False
    try:
        remote_reader, remote_writer = await asyncio.open_connection("127.0.0.1", config["upstream_port"])
        await command(remote_reader, remote_writer, "AUTH", config["admin_password"])
        await command(remote_reader, remote_writer, "SELECT", str(config["database"]))
        await command(remote_reader, remote_writer, "AUTH", config["username"], config["password"])
        prefix = config["prefix"].encode()

        async def requests():
            nonlocal subscribed
            authenticated = False
            while True:
                args = await read(client_reader)
                if not isinstance(args, list) or not args or not all(isinstance(a, bytes) for a in args):
                    raise ValueError("Expected a RESP command array")
                name = args[0].upper()
                if name == b"AUTH":
                    if len(args) not in (2, 3) or not hmac.compare_digest(args[-1], config["password"].encode()):
                        raise ValueError("Invalid gateway authentication")
                    if len(args) == 3 and args[1] not in (b"default", config["username"].encode()):
                        raise ValueError("Invalid gateway user")
                    authenticated = True
                    args = [b"AUTH", config["username"].encode(), config["password"].encode()]
                elif not authenticated:
                    raise ValueError("Authenticate before issuing commands")
                elif name == b"SELECT":
                    if len(args) != 2 or args[1] != b"0":
                        raise ValueError("This endpoint exposes only its private database 0")
                    # ECHO retains pipeline/transaction ordering without allowing
                    # the application Redis ACL user to change database.
                    args = [b"ECHO", b"OK"]
                else:
                    args = translate(args, prefix)
                    if name == b'PSUBSCRIBE':
                        # Redis ACL checks PSUBSCRIBE patterns by exact equality,
                        # not containment. Register only gateway-prefixed patterns.
                        ar, aw = await asyncio.open_connection('127.0.0.1', config['upstream_port'])
                        try:
                            await command(ar, aw, 'AUTH', config['admin_password'])
                            await command(ar, aw, 'ACL', 'SETUSER', config['username'],
                                          *(b'&' + pattern for pattern in args[1:]))
                        finally:
                            aw.close()
                            await aw.wait_closed()
                    if name in {b"SUBSCRIBE", b"PSUBSCRIBE"}:
                        subscribed = True
                remote_writer.write(encode(args))
                await remote_writer.drain()

        async def responses():
            nonlocal subscribed
            while True:
                value = await read(remote_reader)
                if subscribed:
                    value = pubsub_reply(value, prefix)
                    if isinstance(value, list) and len(value) == 3 and value[0] in (b"unsubscribe", b"punsubscribe") and value[2] == 0:
                        subscribed = False
                client_writer.write(encode(value))
                await client_writer.drain()

        tasks = [asyncio.create_task(requests()), asyncio.create_task(responses())]
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            task.result()
    except (OSError, EOFError, asyncio.IncompleteReadError, ConnectionError):
        pass
    except (ValueError, RuntimeError, asyncio.LimitOverrunError):
        # Close on a protocol/authorization violation. Never continue a pipeline
        # after inserting a local response out of order.
        client_writer.write(encode(Error(b"ERR workspace gateway rejected the connection")))
        with contextlib.suppress(ConnectionError):
            await client_writer.drain()
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        for writer in (remote_writer, client_writer):
            if writer:
                writer.close()
                with contextlib.suppress(ConnectionError):
                    await writer.wait_closed()


async def serve(configs):
    servers = []
    connections = set()
    stopped = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stopped.set)

    def accept(reader, writer, config):
        task = asyncio.create_task(gateway(reader, writer, config))
        connections.add(task)
        task.add_done_callback(connections.discard)

    try:
        for config in configs:
            server = await asyncio.start_server(
                lambda r, w, c=config: accept(r, w, c), "127.0.0.1", config["port"])
            servers.append(server)
        await stopped.wait()
    finally:
        for server in servers:
            server.close()
        await asyncio.gather(*(server.wait_closed() for server in servers))
        pending = list(connections)
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
