// Shrinks a photo to a web-sized JPEG, uploads it through the app's storage endpoint and returns the stored path.
// Show the photo with src={"/api/storage" + path}.
function shrink(file: File, maxDim: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) { URL.revokeObjectURL(url); reject(new Error("Could not read the photo")); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((b) => { URL.revokeObjectURL(url); if (b) resolve(b); else reject(new Error("Could not compress the photo")); }, "image/jpeg", 0.8);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not open the photo")); };
    img.src = url;
  });
}

export async function uploadPhoto(file: File, maxDim = 1400): Promise<string> {
  const blob = await shrink(file, maxDim);
  const res = await fetch("/api/storage/uploads/request-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: file.name.replace(/\.[^.]+$/, ".jpg"), size: blob.size, contentType: "image/jpeg" }),
  });
  if (!res.ok) throw new Error("Could not get an upload link");
  const data = await res.json();
  const put = await fetch(data.uploadURL, { method: "PUT", body: blob, headers: { "Content-Type": "image/jpeg" } });
  if (!put.ok) throw new Error("The photo did not upload");
  return String(data.objectPath);
}
