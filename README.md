[![Nuxt Playground: run Nuxt in your browser, edit it live, share a link](./public/og.png)](https://play.nuxt.com)

# Nuxt Playground

Share small Nuxt demos and bug reproductions with a link. The playground runs Nuxt entirely in your browser on [Vivari](https://github.com/maitrungduc1410/vivari), an in-browser Node runtime, so no server runs your app and nothing installs when the page loads.

It starts from Nuxt's minimal starter on Nuxt 4, or on the Nuxt 5 nightly with `?nuxt=5`.

![The playground with app.vue in the editor, the Nuxt welcome page in the preview, and nuxt dev running in the terminal](./docs/screenshot.png)

## Features

- **Editor with types**: Vue's language server type-checks scripts and templates, including Nuxt's auto-imports, components, and routes.
- **Terminal**: a shell where `nuxt dev` runs, and where `pnpm add`, `npm i`, and `nuxt module add` work as they do locally.
- **Modules and Pages panels**: install modules from [nuxt.com/modules](https://nuxt.com/modules) in one click, and open any route of your app in the preview.
- **Share links**: **Share** puts the files you changed into the URL. Nothing is stored on a server.
- **Repository import**: open a directory of a public GitHub, GitLab, Codeberg, or Bitbucket repository by replacing `https://` in its URL with the playground's origin.
- **Built for agents**: `POST /api/share` and the `create-reproduction` tool of [Nuxt's MCP server](https://nuxt.com/mcp) create a share link without a browser, and [WebMCP](https://webmachinelearning.github.io/webmcp/) tools let an agent drive an open tab. [play.nuxt.com/llms.txt](https://play.nuxt.com/llms.txt) explains both.

## For agents

To create a reproduction, send the files that differ from the starter to `POST /api/share`. A `null` value deletes a starter file. `GET /api/share` describes the request as JSON:

```sh
curl -X POST https://play.nuxt.com/api/share \
  -H 'content-type: application/json' \
  -d '{ "files": { "app/app.vue": "<template><h1>Hello</h1></template>" } }'
# { "url": "https://play.nuxt.com/#files=H4sIA…" }
```

The request also takes these optional fields:

- `nuxt`: `5` for the Nuxt 5 nightly starter.
- `repo`: a repository directory's web URL, such as `https://github.com/nuxt/examples/tree/main/examples/hello-world`. The link opens that import, and `files` are what differs from it.
- `ref`: a branch, tag, or commit of `repo`.

Nuxt's MCP server at `https://nuxt.com/mcp` has a `create-reproduction` tool that takes the same fields, calls this endpoint and returns the URL:

```sh
claude mcp add --transport http nuxt https://nuxt.com/mcp
```

A share link is `/#files=` followed by the base64url of the gzipped JSON of those files. You can build one yourself with the same format.

In a browser that supports WebMCP, the page registers the `get_status`, `read_file`, `write_files`, `open_preview`, `open_repository`, and `create_share_link` tools.

## Run locally

You need Node.js and pnpm (Corepack picks the version from `package.json`). The first build also needs Rust, which the build script installs when it's missing.

1. Install the dependencies:

   ```sh
   pnpm install
   ```

2. Build Vivari's Wasm, the starter snapshots, and the app:

   ```sh
   pnpm build:vercel
   ```

3. Start the development server:

   ```sh
   pnpm dev
   ```

The snapshots stay in `public/snapshots/`, so you only rebuild them when a starter or the snapshot script changes.

## Contributing

Bug reports and pull requests are welcome. Read [CONTRIBUTING.md](./CONTRIBUTING.md) before you open one, and see [How the playground works](./docs/internals.md) for the architecture, the Vivari patch, the snapshot build, and known issues.

## License

[MIT](./LICENSE)
