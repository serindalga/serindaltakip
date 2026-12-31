const PASSWORD_KEY = 'makrotakip_app_password';

export function getStoredPassword(): string {
  return localStorage.getItem(PASSWORD_KEY) || '';
}

export function setStoredPassword(pwd: string): void {
  localStorage.setItem(PASSWORD_KEY, pwd.trim());
}

export async function callAiApi(payload: any) {
  const res = await fetch('/api/ai', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-app-password': getStoredPassword()
    },
    body: JSON.stringify(payload)
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'AI isteği başarısız oldu.');
  }
  return data;
}

export async function searchFoodDatabase(params: { query?: string; barcode?: string }) {
  const sp = new URLSearchParams();
  if (params.query) sp.set('query', params.query);
  if (params.barcode) sp.set('barcode', params.barcode);

  const res = await fetch(`/api/food-search?${sp.toString()}`, {
    headers: {
      'x-app-password': getStoredPassword()
    }
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Veritabanı araması başarısız.');
  }
  return data.results || [];
}

// iPhone fotoğraflarını hızlı ve düşük kotayla göndermek için sıkıştırma
export function compressImageToBase64(file: File, maxDim = 1024): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        resolve({
          base64: dataUrl.split(',')[1],
          mimeType: 'image/jpeg'
        });
      };
      img.onerror = reject;
      img.src = e.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Ses kaydını Base64'e çevirme
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = reader.result as string;
      resolve(dataUrl.split(',')[1]);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}