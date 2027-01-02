// Yazıyı panoya kopyalar. Yerel ağ adresinde (http) tarayıcı pano iznini kapatır; o zaman eski yöntemle dener.
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* aşağıdaki yönteme geç */ }
  const host = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body; // açık pencere dışındaki alan seçilemez
  const box = document.createElement('textarea'); box.value = text; box.readOnly = true; box.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  const back = document.activeElement; host.append(box); box.select(); let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* desteklenmiyor */ }
  box.remove(); back?.focus?.(); if (!ok) window.prompt('Kopyalanamadı. Yazıyı buradan seçip kopyalayın:', text); return ok;
}
