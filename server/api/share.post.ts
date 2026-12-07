// POST { files: { "app/app.vue": "…" }, nuxt?, repo?, ref? } answers { url }; see
// server/utils/share.ts, and GET /api/share for the contract agents read.
export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => {
    throw createError({ statusCode: 400, statusMessage: 'Invalid share request', message: `The body is not JSON. Send content-type: application/json and a body such as { "files": { "app/app.vue": "<template><h1>Hello</h1></template>" } }. See ${getRequestURL(event).origin}/llms.txt.` })
  })
  return { url: await createShareUrl(body, getRequestURL(event).origin) }
})
