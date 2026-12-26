import { trackSearch, metric, trackList, followPhoto, forgetSearch } from './photo-metrics';
import { focusScore } from '../lib/label-camera-frame';
import { confirmedOffers, markDescription } from './label-confirmation';
import type { PhotoChoice, PhotoResult } from '../lib/photo-ai';

const eur = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });
const instructions: Record<PhotoResult['reason'], string> = {
  clear: 'Porovnajte označenie so štítkom. Ťuknutím ho potvrďte.',
  ambiguous: 'Našli sme viac možností. Vyberte presné označenie vrátane značky a farby.',
  small: 'Priblížte sa k označeniu pri displeji alebo ku kódu na náplni. Odfoťte ho celé.',
  suffix:
    'Koniec označenia nie je čitateľný. Na ďalšom zábere nechajte aj posledné písmená, napríklad H, XL alebo e.',
  reflection: 'Štítok sa leskne. Skúste ho odfotiť zboku bez blesku.',
  blur: 'Záber je neostrý. Podržte telefón pokojne a zaostrite na celý kód.',
  conflict: 'Označenie sa nepodarilo jednoznačne prečítať. Skúste detail celého štítku vrátane koncovky.',
  unrelated: 'Na obrázku sa nepodarilo rozpoznať tlačiareň ani náplň. Skúste záber so štítkom.',
  missing: 'Presnú zhodu v ponuke sme nenašli. Odfoťte celý kód alebo ho zadajte ručne.',
};

// The customer sees the exact pixels that will leave the device, with no original file metadata.
async function jpeg(canvas: HTMLCanvasElement) {
  for (const quality of [0.92, 0.83, 0.72, 0.58, 0.45]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob?.type === 'image/jpeg' && blob.size <= 950_000) return blob;
  }
  throw Error('size');
}
function frame(image: CanvasImageSource, w: number, h: number) {
  if (!w || !h || w * h > 64_000_000) throw Error('size');
  const scale = Math.min(1, 2048 / Math.max(w, h));
  const result = document.createElement('canvas');
  result.width = Math.round(w * scale);
  result.height = Math.round(h * scale);
  const ctx = result.getContext('2d', { alpha: false })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, result.width, result.height);
  ctx.drawImage(image, 0, 0, result.width, result.height);
  return result;
}

function askTomas(mark: PhotoChoice) {
  const panel = document.querySelector<HTMLElement>('[data-ai-sales-assistant][data-ready="1"]');
  const field = panel?.querySelector<HTMLInputElement>('[data-ai-input]');
  if (!panel || !field || !panel.querySelector('[data-ai-mode="shop"]')) return false;
  if (!panel.classList.contains('is-open'))
    panel.querySelector<HTMLButtonElement>('[data-ai-toggle]')?.click();
  if (!panel.classList.contains('is-open')) return false;
  panel.querySelector<HTMLButtonElement>('[data-c-back]')?.click();
  panel.querySelector<HTMLButtonElement>('[data-ai-mode="shop"]')!.click();
  if (!field.value.trim())
    field.value =
      mark.kind === 'Tlačiareň'
        ? 'Ktoré náplne sú vhodné pre ' + mark.name + '?'
        : 'Hľadám ' +
          mark.kind.toLocaleLowerCase('sk') +
          ' ' +
          [mark.brand, mark.name, mark.color].filter(Boolean).join(' ') +
          '. Aké možnosti máte skladom?';
  field.focus();
  return true;
}

export function setupPhotoAdvisor(root: HTMLElement, start: () => void, local: (file: File) => void) {
  const button = (name: string) => root.querySelector<HTMLButtonElement>('[data-' + name + ']')!;
  const camera = button('camera'),
    snap = button('snap'),
    send = button('send'),
    reset = button('reset'),
    fallback = button('local');
  const file = root.querySelector<HTMLInputElement>('[data-file]')!;
  const video = root.querySelector<HTMLVideoElement>('[data-view]')!;
  const preview = root.querySelector<HTMLImageElement>('[data-preview]')!;
  const status = root.querySelector<HTMLElement>('[data-message]')!;
  const choices = root.querySelector<HTMLElement>('[data-choices]')!;
  const products = root.querySelector<HTMLElement>('[data-products]')!;
  const acquire = root.querySelector<HTMLElement>('[data-acquire]')!;
  let active: AbortController | undefined;
  let photo: Blob | undefined,
    hint = '',
    waitingForCamera = false;
  const stopCamera = () => {
    waitingForCamera = false;
    (video.srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    video.hidden = snap.hidden = true;
  };
  function clear() {
    active?.abort();
    active = undefined;
    stopCamera();
    if (preview.src) URL.revokeObjectURL(preview.src);
    preview.removeAttribute('src');
    preview.hidden = reset.hidden = fallback.hidden = send.hidden = true;
    acquire.hidden = false;
    choices.replaceChildren();
    products.replaceChildren();
    status.textContent = '';
    photo = undefined;
    hint = '';
  }
  function begin() {
    forgetSearch();
    const brand = hint;
    clear();
    start();
    hint = brand;
    acquire.hidden = true;
    reset.hidden = false;
    reset.textContent = 'Zrušiť';
    active = new AbortController();
    return active.signal;
  }
  function message(text: string) {
    status.textContent = text;
    status.focus({ preventScroll: true });
  }
  async function prepare(canvas: HTMLCanvasElement, signal: AbortSignal) {
    const value = await jpeg(canvas);
    if (signal.aborted) return;
    photo = value;
    preview.src = URL.createObjectURL(photo);
    preview.hidden = send.hidden = fallback.hidden = false;
    status.textContent =
      'Skontrolujte fotku pred odoslaním.' + (hint ? ' Predchádzajúca značka je ' + hint + '.' : '');
    send.focus();
  }
  function failInput(signal: AbortSignal) {
    if (signal.aborted) return;
    clear();
    message('Tento obrázok neviem otvoriť. Skúste JPG alebo PNG do 22 MB.');
  }
  file.addEventListener('change', async () => {
    const source = file.files?.[0];
    file.value = '';
    if (!source) return;
    const signal = begin();
    const url = URL.createObjectURL(source);
    try {
      if (
        source.size > 22 * 1024 * 1024 ||
        !/^image\/(jpeg|jpg|webp|png|avif|heif|heic|bmp)$/i.test(source.type)
      )
        throw Error('type');
      const img = new Image();
      img.src = url;
      await img.decode();
      if (!signal.aborted) await prepare(frame(img, img.naturalWidth, img.naturalHeight), signal);
    } catch {
      failInput(signal);
    } finally {
      URL.revokeObjectURL(url);
    }
  });
  camera.hidden = !navigator.mediaDevices?.getUserMedia;
  camera.addEventListener('click', async () => {
    const signal = begin();
    try {
      status.textContent = 'Povoľte prístup ku kamere alebo vyberte obrázok.';
      waitingForCamera = true;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      if (signal.aborted || document.hidden) {
        stream.getTracks().forEach((t) => t.stop());
        if (!signal.aborted) clear();
        return;
      }
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (signal.aborted) return;
      snap.hidden = false;
      status.textContent = 'Zaostrite na celý názov modelu alebo kód náplne.';
      snap.focus();
    } catch {
      if (!signal.aborted) {
        clear();
        message('Fotoaparát nie je dostupný. Vyberte fotku z galérie alebo zadajte kód.');
      }
    }
  });
  snap.addEventListener('click', async () => {
    const signal = active!.signal;
    snap.hidden = true;
    try {
      let best: HTMLCanvasElement | undefined,
        score = -1;
      const sample = document.createElement('canvas');
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 110));
        if (signal.aborted) return;
        const candidate = frame(video, video.videoWidth, video.videoHeight);
        const value = focusScore(candidate, sample);
        if (!best || value > score) {
          best = candidate;
          score = value;
        }
      }
      stopCamera();
      await prepare(best!, signal);
    } catch {
      failInput(signal);
    }
  });
  const action = (parent: HTMLElement, label: string, fn: (b: HTMLButtonElement) => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', () => fn(b));
    parent.append(b);
  };
  async function select(mark: PhotoChoice, b?: HTMLButtonElement) {
    active?.abort();
    active = new AbortController();
    const { signal } = active;
    choices.querySelectorAll('button').forEach((el) => el.setAttribute('aria-pressed', String(el === b)));
    products.replaceChildren();
    status.textContent = 'Overujeme ponuku v katalógu…';
    try {
      const rows = await confirmedOffers({ ...mark, refs: [] }, signal);
      const rank = (type?: string) => (type === 'compatible' ? 0 : type === 'original' ? 1 : 2);
      const offers = [...new Map(rows.map((row) => [row.url, row])).values()].sort(
        (a, b) => rank(a.type) - rank(b.type),
      );
      if (signal.aborted) return;
      if (!offers.length) { metric('empty'); throw Error('missing'); }
      const printer = mark.kind === 'Tlačiareň';
      if (mark.badge && printer && offers.length === 1) {
        followPhoto(offers[0].url);
        location.assign(offers[0].url);
        return;
      }
      status.textContent = printer
        ? mark.badge ? 'Ktorý model máte? Skontrolujte posledné písmená na štítku.' : 'Otvorte ponuku pre potvrdený model.'
        : 'Produkty pre potvrdené označenie';
      if (mark.brand === 'HP' && (!printer || /e$/i.test(mark.name)))
        status.textContent += ' Pri aktívnom HP+ použite originálne náplne HP.';
      for (const row of offers) {
        const link = document.createElement('a');
        link.href = row.url;
        link.textContent = printer
          ? 'Náplne pre ' + row.title
          : [row.title, row.price && row.price > 0 ? eur.format(row.price) + ' s DPH' : '', row.availability]
              .filter(Boolean)
              .join(' · ');
        products.append(link);
      }
      trackList(products,!printer);
      if (!mark.badge) action(products, 'Poradiť sa s AI Tomášom', () => {
        if (!askTomas(mark))
          message('Poradcu sa teraz nepodarilo otvoriť. Ponuku môžete otvoriť priamo vyššie.');
      });
      products.scrollIntoView({ block: 'nearest' });
    } catch (error) {
      if (!signal.aborted) {
        if (!(error instanceof Error && error.message === 'missing')) metric('error');
        if (!b) { fallback.hidden = acquire.hidden = false; }
        message('Aktuálnu ponuku sa nepodarilo overiť. Skúste to znova.');
      }
    }
  }
  send.addEventListener('click', async () => {
    if (!photo || !active || send.hidden) return;
    trackSearch('openai');
    const task = active;
    send.hidden = fallback.hidden = true;
    message('Rozpoznávame označenie a hľadáme zhodu v katalógu…');
    const timer = setTimeout(() => task.abort(), 40000);
    try {
      const res = await fetch('/api/ai-photo', {
        method: 'POST',
        body: photo,
        signal: task.signal,
        cache: 'no-store',
        headers: {
          'Content-Type': 'image/jpeg',
          'X-TM-Photo': 'send',
          'X-TM-Brand': hint.replace(/[^A-Za-z0-9 .-]/g, ''),
        },
      });
      if (!res.ok) throw Error('provider');
      const data: PhotoResult = await res.json();
      if (task.signal.aborted) return;
      message(instructions[data.reason]);
      if (data.reason === 'clear' && data.choices.length === 1 && data.choices[0].badge) {
        reset.textContent = 'Začať odznova';
        clearTimeout(timer);
        await select(data.choices[0]);
        return;
      }
      metric(data.choices.length ? 'choice':'empty');
      for (const mark of data.choices)
        action(choices, markDescription({ ...mark, refs: [] }), (b) => {
          void select(mark, b);
        });
      hint = data.choices.length ? '' : data.brand;
      if (hint) status.textContent += ' Pri ďalšej fotke zohľadníme značku ' + hint + '.';
      fallback.hidden = !!data.choices.length;
      acquire.hidden = !!data.choices.length;
      reset.textContent = 'Začať odznova';
      status.scrollIntoView({ block: 'nearest' });
    } catch {
      if (active !== task) return;
      metric(task.signal.aborted ? 'timeout':'error');
      message('Rozpoznanie cez OpenAI sa nepodarilo. Skúste čítanie v zariadení alebo ručné zadanie.');
      fallback.hidden = false;
      acquire.hidden = false;
      hint = '';
    } finally {
      clearTimeout(timer);
    }
  });
  fallback.addEventListener('click', () => {
    if (!photo) return;
    const input = new File([photo], 'stitok.jpg', { type: 'image/jpeg' });
    clear();
    local(input);
  });
  reset.addEventListener('click', () => {
    if (reset.textContent === 'Zrušiť') metric('cancel');
    forgetSearch();
    clear();
    file.focus();
  });
  window.addEventListener('pagehide', clear);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (waitingForCamera || video.srcObject)) clear();
  });
  root.hidden = false;
  return clear;
}
