# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Existing Svelte UI in an Electron desktop application. Flowbite supplies interactive primitives; NuZ owns workspace operations and integration APIs.

## Users

A developer working with Git repositories, local applications and coding agents. The application adapts to each developer’s selected repositories and tools.

## Product Purpose

Keep repository workspaces, application previews, agent conversations, terminals and environment management together so the user can prepare a project, make changes, inspect the result and resume work.

## Operating Context

A local desktop tool. NuZ Dev is separate from the installed NuZ application. The application inside the preview is the user's project, not NuZ itself.

## Capabilities and Constraints

- Preserve existing workspace, repository, preview, chat, terminal, settings, monitoring and capture capabilities.
- Integrations are configured through their name, repositories and operational skill; project topology is not a fixed NuZ template.
- This redesign may reorganize visual grouping, proportions and spacing, as explicitly confirmed by the user.
- Preserve operational logic, user data and existing workflows. Do not operate on real workspaces or resources as part of visual work.
- Work only in the source-backed Dev application. Do not update, stop or modify installed NuZ.
- Do not run tests, builds or automated detectors for this work.

## Brand Commitments

Keep NuZ's name, squirrel identity and current palette. The user supplied T3 Code as a visual reference and requested shadcn-like component styling. The current request is a full GUI redesign, not another conservative polish pass.

## Evidence on Hand

- Existing implementation under `web/src/`.
- `README.md` describes the product and installation options.
- The user's T3 screenshot supplies visual direction, not new product capabilities.
- Dev currently exposes no workspaces. Do not fabricate running services, agent conversations, success metrics or resource readiness to populate the redesign.

## Product Principles

- Keep project execution separate from visual presentation.
- Make the active workspace and available actions easy to identify.
- Treat agent output and independently verified environment readiness as different things.
- Preserve working capabilities while replacing the unsatisfactory visual composition.
