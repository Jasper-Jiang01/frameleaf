import { useEffect, useRef } from 'react'

export function PixelCanvas({ image }: { image: ImageData }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    el.width = image.width
    el.height = image.height
    el.getContext('2d')!.putImageData(image, 0, 0)
  }, [image])

  return <canvas ref={canvasRef} />
}
