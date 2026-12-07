# Contributing

Thanks for helping improve the Nuxt Playground.

## Report a bug

Open an issue with a share link that shows the problem, the browser and device you used, and what you expected to happen. If the problem only happens in the playground and not in a local Nuxt app, say so: it often comes from Vivari, the in-browser runtime.

## Open a pull request

1. Follow [Run locally](./README.md#run-locally) to build the snapshots and start the development server.
2. Make your change, and check it in the preview on both starters (`/` and `/?nuxt=5`).
3. Write the commit message as a [Conventional Commit](https://www.conventionalcommits.org), such as `fix: keep the preview on its path after a reload`.
4. Open the pull request with a short description of what changed and how you checked it.

## Learn how the playground works

[How the playground works](./docs/internals.md) explains each part of the app, how the starter snapshots are built and cached, the deployment, and known issues.

It also lists the fixes that `patches/@vivari__core@1.5.0.patch` applies to the npm release of `@vivari/core`, and the upstream Vivari pull requests. When you add or drop a fix, update that list in the same pull request. When a Vivari release has every fix, depend on it and delete the patch.
