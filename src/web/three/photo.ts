/**
 * La foto del visor 3D: el lienzo WebGL más los rótulos HTML que flotan encima (las cotas), que
 * `toDataURL` solo no trae. Cada rótulo visible se vuelve a dibujar sobre la imagen con su fondo,
 * su borde y sus textos, con la fuente y el color con que se ven en pantalla.
 */

function font(cs: CSSStyleDeclaration) {
  return cs.font || `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y); ctx.lineTo(x + w - rr, y); ctx.arcTo(x + w, y, x + w, y + rr, rr)
  ctx.lineTo(x + w, y + h - rr); ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr)
  ctx.lineTo(x + rr, y + h); ctx.arcTo(x, y + h, x, y + h - rr, rr)
  ctx.lineTo(x, y + rr); ctx.arcTo(x, y, x + rr, y, rr)
  ctx.closePath()
}

/** Dibuja el lienzo recién pintado y, encima, los rótulos de `layer` (si hay); devuelve la imagen en JPG. */
export function photoWithLabels(gl: HTMLCanvasElement, layer: HTMLElement | null | undefined, quality = 0.92) {
  const out = document.createElement('canvas')
  out.width = gl.width; out.height = gl.height
  const ctx = out.getContext('2d')
  if (!ctx) return gl.toDataURL('image/jpeg', quality)
  ctx.drawImage(gl, 0, 0)
  if (layer) {
    const box = gl.getBoundingClientRect()
    const k = box.width > 0 ? gl.width / box.width : 1
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' }
    for (const el of Array.from(layer.children) as HTMLElement[]) {
      if (!visible(el)) continue
      const cs = getComputedStyle(el), r = el.getBoundingClientRect()
      const x = (r.left - box.left) * k, y = (r.top - box.top) * k, w = r.width * k, h = r.height * k
      roundRect(ctx, x, y, w, h, parseFloat(cs.borderTopLeftRadius) * k || 0)
      ctx.fillStyle = cs.backgroundColor
      ctx.fill()
      const bw = parseFloat(cs.borderTopWidth)
      if (bw > 0) { ctx.lineWidth = bw * k; ctx.strokeStyle = cs.borderTopColor; ctx.stroke() }
      // cada texto, donde está en pantalla, con su fuente y su color
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.textContent ?? ''
        if (!text.trim() || !n.parentElement) continue
        const range = document.createRange(); range.selectNodeContents(n)
        const tr = range.getBoundingClientRect()
        if (tr.width === 0) continue
        const pcs = getComputedStyle(n.parentElement)
        ctx.font = font(pcs)
        ctx.fillStyle = pcs.color
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left'
        const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string }
        if ('letterSpacing' in c) c.letterSpacing = pcs.letterSpacing === 'normal' ? '0px' : `${parseFloat(pcs.letterSpacing) * k}px`
        // la fuente va en px de pantalla: se escala al tamaño del lienzo
        ctx.save(); ctx.translate((tr.left - box.left) * k, (tr.top - box.top + tr.height / 2) * k); ctx.scale(k, k)
        ctx.fillText(text, 0, 0)
        ctx.restore()
      }
    }
  }
  return out.toDataURL('image/jpeg', quality)
}
