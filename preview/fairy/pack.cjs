// Run with the same @napi-rs/canvas dependency as render.cjs.
const {createCanvas, loadImage} = require('@napi-rs/canvas')
const {writeFileSync} = require('node:fs')
const {join} = require('node:path')

async function pack() {
  const chunks = []
  const icon = createCanvas(128,128)
  const sizes = [218, 166, 159, 92, 69, 52, 53, 64]
  const sources = []
  for (const [index, size] of [...sizes, icon.width].entries()) {
    const ctx = createCanvas(size, size).getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    if (index === sizes.length) {
      ctx.drawImage(icon, 0, 0)
    } else {
      const img = await loadImage(join(__dirname, 'layer', 'layer'+(index+1)+'.png'))
      sources.push(img)
      ctx.drawImage(img, 0, 0, size, size)
      if (index < 7) {
        const d = 128 * size / sizes[0]
        const offset = (128-d)/2 + (index === 6 ? 8 : 0)
        icon.getContext('2d').drawImage(img, offset, offset, d, d)
      }
    }
    const pixels = Buffer.from(ctx.getImageData(0, 0, size, size).data)
    // LVGL ARGB8888 on a little-endian target.
    for (let i = 0; i < pixels.length; i += 4) {
      const red = pixels[i]
      pixels[i] = pixels[i+2]
      pixels[i+2] = red
    }
    const header = Buffer.alloc(4)
    header.writeUInt32LE(size)
    chunks.push(header, pixels)
  }

  // A single opaque RGB565 backdrop for conversation. Keep layer 7 separate
  // so only its small central area needs redrawing while audio is playing.
  const backdrop = createCanvas(320, 240)
  const ctx = backdrop.getContext('2d')
  ctx.fillStyle = '#020613'
  ctx.fillRect(0, 0, 320, 240)
  for (let i = 0; i < 7; i++) {
    if (i === 6) continue
    const size = sizes[i]
    ctx.drawImage(sources[i], (320-size)/2, (240-size)/2, size, size)
  }
  const rgba = ctx.getImageData(0, 0, 320, 240).data
  const rgb565 = Buffer.alloc(320 * 240 * 2)
  for (let i = 0; i < 320 * 240; i++) {
    const p = i * 4
    const pixel = ((rgba[p] & 0xf8) << 8) | ((rgba[p+1] & 0xfc) << 3) | (rgba[p+2] >> 3)
    rgb565.writeUInt16LE(pixel, i * 2)
  }
  chunks.push(rgb565)
  writeFileSync(join(__dirname, 'fairy_layers.bin'), Buffer.concat(chunks))
}
pack()
