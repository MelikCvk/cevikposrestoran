// Paket ana node_modules klasöründe yoksa depoyla gelen kopyayı kullanır.
const parentURL = new URL('./parcalar/yok.mjs', import.meta.url).href;
export async function resolve(name, context, next) {
  try { return await next(name, context); } catch (e) {
    if (e.code !== 'ERR_MODULE_NOT_FOUND' || /^([./]|\w+:)/.test(name)) throw e;
    return next(name, { ...context, parentURL });
  }
}
