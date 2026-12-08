// Adelanta el reloj de Node CLOCK_SHIFT_DAYS días (sigue avanzando). Se carga con --import; ver future-clock.mjs.
const days = Number(process.env.CLOCK_SHIFT_DAYS ?? 0);
if (days) {
  const RealDate = Date;
  const now = () => RealDate.now() + days * 86_400_000;
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) =>
      Reflect.construct(target, args.length > 0 ? args : [now()], newTarget),
    apply: () => new RealDate(now()).toString(),
    get: (target, key, receiver) => (key === "now" ? now : Reflect.get(target, key, receiver)),
  });
}
