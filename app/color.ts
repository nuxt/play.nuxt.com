// codelet and xterm take colors as hex, and Nuxt UI's tokens resolve to oklch: a
// pixel painted with the token reads back as sRGB.
let pixel: CanvasRenderingContext2D | undefined

/** The current value of a Nuxt UI color token, such as `--ui-bg`, as `#rrggbb`. */
export function tokenHex(token: string) {
  pixel ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const probe = document.body.appendChild(document.createElement('div'))
  probe.style.color = `var(${token})`
  pixel.fillStyle = getComputedStyle(probe).color
  probe.remove()
  pixel.fillRect(0, 0, 1, 1)
  return `#${[...pixel.getImageData(0, 0, 1, 1).data.slice(0, 3)].map(c => c.toString(16).padStart(2, '0')).join('')}`
}
