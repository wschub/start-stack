"use client";

import { useEffect } from "react";

const CHANNEL = "session";

/** Dice a las demás pestañas que aquí entró o salió alguien. */
export function announceSessionChange(): void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage("changed");
  channel.close();
}

/**
 * Vuelve a pedir la página al servidor, que decide qué se ve, cuando otra pestaña cambia de sesión o cuando el navegador
 * recupera con «atrás» una página que tenía guardada.
 */
export function useSessionSync(): void {
  useEffect(() => {
    const reload = () => window.location.reload();
    const channel = new BroadcastChannel(CHANNEL);
    channel.addEventListener("message", reload);
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) reload();
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      channel.close();
      window.removeEventListener("pageshow", onShow);
    };
  }, []);
}

let privatePageShown = false;

/** Lo llama toda página privada: en este documento ya hubo datos de alguien. */
export function useMarkPrivatePage(): void {
  useEffect(() => {
    privatePageShown = true;
  }, []);
}

/**
 * En la página de entrada: si se llegó navegando desde una página privada (la sesión terminó por el camino), se recarga
 * entera. Si no, el router guardaría las páginas de quien estaba, y «atrás» las volvería a enseñar.
 */
export function useForgetPrivatePages(): void {
  useEffect(() => {
    if (privatePageShown) window.location.reload();
  }, []);
}
