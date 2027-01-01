const MAX_SIDE = 1080
/** Сервер приймає до 400 КБ; у base64 це на третину більше */
const MAX_CHARS = 530_000

/** Знімок із камери важить 3–8 МБ; зменшений JPEG — близько 150 КБ і вже без геоміток */
export const shrinkPhoto = (file: File) => open(file, (img) => frame(img, img.naturalWidth, img.naturalHeight))

/** Квадрат 512 × 512. У вертикальному фото обличчя зазвичай вище середини, тому й вирізаємо трохи вище. */
export const shrinkAvatar = (file: File) => open(file, (img) => {
  const side = Math.min(img.naturalWidth, img.naturalHeight)
  const square = document.createElement('canvas')
  square.width = square.height = Math.min(512, side)
  square.getContext('2d')!.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 3, side, side, 0, 0, square.width, square.width)
  return frame(square, square.width, square.width)
})

async function open(file: File, draw: (img: HTMLImageElement) => string): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return draw(img)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Зменшений JPEG із фото або кадру відео */
export function frame(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d')!
  // JPEG не має прозорості: без тла прозорі місця стали б чорними
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  let out = ''
  for (const quality of [0.8, 0.6, 0.4, 0.2]) {
    out = canvas.toDataURL('image/jpeg', quality)
    if (out.length <= MAX_CHARS) break
  }
  return out
}
