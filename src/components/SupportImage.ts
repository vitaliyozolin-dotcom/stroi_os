export async function supportImage(file:File){
  if (!['image/jpeg','image/webp','image/png'].includes(file.type) || file.size>20*1024*1024)
    throw Error('Выберите JPG, PNG или WebP до 20 МБ.');
  const url=URL.createObjectURL(file);
  try {
    const img=new Image();
    img.src=url;
    await img.decode();
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d');
    if (!ctx) throw Error();
    for(const max of [2560,2048,1600,1200,900]){
      const scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      ctx.fillStyle='white';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL('image/jpeg',0.88);
      if(data.startsWith('data:image/jpeg;base64,') && data.length<=950000) return data;
    }
    throw Error();
  } catch { throw Error('Не удалось обработать изображение. Выберите другой файл.'); }
  finally { URL.revokeObjectURL(url); }
}
