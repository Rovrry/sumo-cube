import imageCompression from 'browser-image-compression'
import { sanitizeSvg } from '@/core/svgSanitizer'

export interface ProcessedImageResult {
  image: string
  imageType: 'svg' | 'png' | 'jpeg' | 'webp'
}

export async function processUploadedImage(file: File): Promise<ProcessedImageResult> {
  if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
    const rawText = await file.text()
    const clean = sanitizeSvg(rawText)
    if (!clean) {
      throw new Error('SVG 文件格式无效或未通过安全净化校验')
    }
    return { image: clean, imageType: 'svg' }
  }

  if (!/^image\/(png|jpeg|jpg|webp)$/.test(file.type)) {
    throw new Error('仅支持 SVG、PNG、JPG、WebP 格式图片')
  }

  const compressed = await imageCompression(file, {
    maxSizeMB: 0.25,
    maxWidthOrHeight: 512,
    useWebWorker: false
  })

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(compressed)
  })

  const subtype = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpeg'
  return { image: dataUrl, imageType: subtype }
}
