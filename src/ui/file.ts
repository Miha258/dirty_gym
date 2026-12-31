/** На телефоні «Поділитися», на комп'ютері завантаження: у встановленому PWA на iPhone воно ненадійне */
export const canSend = (f: File) => matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [f] })
export async function saveFile(f: File): Promise<void> {
  if (canSend(f)) return navigator.share({ files: [f] }).catch(() => {})
  const a = document.createElement('a')
  a.href = URL.createObjectURL(f)
  a.download = f.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
