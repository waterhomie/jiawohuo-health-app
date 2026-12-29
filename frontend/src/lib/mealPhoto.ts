export async function mealPhoto(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) {
    throw new Error("请选择 JPEG、PNG、WebP 或手机拍摄的照片。");
  }
  if (file.size > 16 * 1024 * 1024) throw new Error("照片超过 16 MB，请先裁剪或压缩。");
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error();
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.84);
    if (!data.startsWith("data:image/jpeg;base64,") || data.length > 2_000_000) throw new Error();
    return data;
  } catch {
    throw new Error("无法读取这张照片，请换成 JPG 或 PNG 再试。");
  } finally {
    URL.revokeObjectURL(source);
  }
}
