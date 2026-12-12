---
name: Shared API codegen inference
description: Why generated shared clients need explicit library compatibility rather than tool-peer inference.
---

Pin codegen compatibility to the libraries consumed by the workspace, rather than
assuming the generator's automatically inferred peer versions match the apps.

**Why:** In a shared source directory, Orval can resolve its own Zod peer instead
of the consumer's Zod major and fail to infer TanStack Query's version. Generation
can succeed while emitting incompatible validators and hook signatures.

**How to apply:** When changing codegen or upgrading its dependencies, verify the
consumer versions and run the shared library typecheck after regeneration. Keep
compatibility choices explicit until package-resolution inference is reliable.
