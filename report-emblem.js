let emblem;

export function loadReportEmblem() {
  emblem ??= fetch(new URL('./report-portrait.png', import.meta.url))
    .then(response => {
      if (!response.ok) throw new Error('Не удалось загрузить эмблему сайта.');
      return response.blob();
    })
    .then(blob => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    }))
    .catch(error => {
      emblem = undefined;
      throw error;
    });
  return emblem;
}

export function pdfHeadingContent(stack, emblem, width) {
  return emblem
    ? {columns:[{image:emblem, width}, {stack}], columnGap:11}
    : {stack};
}
