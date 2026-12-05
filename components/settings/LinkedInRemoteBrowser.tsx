import { useCallback, useEffect, useRef, useState } from "react";

type ControlResult = { status: "ready" | "authenticated" | "expired" | "finishing"; image?: string };

export default function LinkedInRemoteBrowser({
  accountId,
  onComplete,
  onCancel,
}: {
  accountId: string;
  onComplete: () => void;
  onCancel: () => void;
}) {
  const [image, setImage] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "finishing" | "expired" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const completedRef = useRef(false);
  const actionQueue = useRef<Promise<void>>(Promise.resolve());
  const pointerStart = useRef<{ x: number; y: number } | null>(null);

  const loadScreen = useCallback(async () => {
    try {
      const response = await fetch(`/api/accounts/${accountId}/login/control`, { cache: "no-store" });
      const data = (await response.json()) as ControlResult;
      if (data.status === "authenticated") {
        if (!completedRef.current) {
          completedRef.current = true;
          onComplete();
        }
        return false;
      }
      if (data.status === "expired") {
        setStatus("expired");
        return false;
      }
      if (data.status === "finishing") {
        setStatus("finishing");
        return true;
      }
      if (!response.ok || !data.image) {
        setStatus("error");
        return true;
      }
      setImage(`data:image/png;base64,${data.image}`);
      setStatus("ready");
      return true;
    } catch {
      setStatus("error");
      return true;
    }
  }, [accountId, onComplete]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const poll = async () => {
      const keepPolling = await loadScreen();
      if (!stopped && keepPolling) timer = setTimeout(poll, 1400);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [loadScreen]);

  function send(action: Record<string, unknown>) {
    if (completedRef.current) return;
    actionQueue.current = actionQueue.current.then(async () => {
      if (completedRef.current) return;
      setBusy(true);
      try {
        const response = await fetch(`/api/accounts/${accountId}/login/control`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(action),
        });
        const data = (await response.json()) as ControlResult;
        if (data.status === "authenticated") {
          if (!completedRef.current) {
            completedRef.current = true;
            onComplete();
          }
        } else if (data.status === "expired") {
          setStatus("expired");
        } else if (!response.ok) {
          setStatus("error");
        } else {
          await loadScreen();
        }
      } catch {
        setStatus("error");
      } finally {
        setBusy(false);
      }
    }).catch(() => {});
  }

  function screenPoint(event: React.MouseEvent<HTMLImageElement>) {
    const img = imageRef.current;
    if (!img) return null;
    const rect = img.getBoundingClientRect();
    return {
      x: Math.round(((event.clientX - rect.left) / rect.width) * img.naturalWidth),
      y: Math.round(((event.clientY - rect.top) / rect.height) * img.naturalHeight),
    };
  }

  function beginScreenGesture(event: React.MouseEvent<HTMLImageElement>) {
    event.currentTarget.parentElement?.focus();
    pointerStart.current = screenPoint(event);
  }

  function endScreenGesture(event: React.MouseEvent<HTMLImageElement>) {
    const start = pointerStart.current;
    const end = screenPoint(event);
    pointerStart.current = null;
    if (!start || !end) return;
    if (Math.hypot(end.x - start.x, end.y - start.y) > 6) {
      send({ kind: "drag", x1: start.x, y1: start.y, x2: end.x, y2: end.y });
    } else {
      send({ kind: "click", x: end.x, y: end.y });
    }
  }

  function handleKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key.length === 1) {
      event.preventDefault();
      send({ kind: "type", text: event.key });
      return;
    }
    const allowed = new Set(["Enter", "Tab", "Backspace", "Delete", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", " "]);
    if (allowed.has(event.key)) {
      event.preventDefault();
      send({ kind: "key", key: event.key === " " ? "Space" : event.key === "Tab" && event.shiftKey ? "Shift+Tab" : event.key });
    }
  }

  function handleWheel(event: React.WheelEvent<HTMLDivElement>) {
    event.preventDefault();
    const deltaY = Math.max(-800, Math.min(800, Math.round(event.deltaY)));
    send({ kind: "scroll", deltaY });
  }

  async function cancel() {
    await fetch(`/api/accounts/${accountId}/login/manual-cancel`, { method: "POST" }).catch(() => {});
    onCancel();
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg bg-info/10 text-info text-xs p-3">
        Sesión temporal privada del navegador de Linki. Inicia sesión en LinkedIn desde esta pantalla y resuelve cualquier verificación manualmente. No compartas la contraseña ni cookies por el chat. Se cierra tras 15 minutos sin actividad.
      </div>
      <div
        className="w-full overflow-hidden rounded-lg border border-base-300 bg-black focus:outline-none focus:ring-2 focus:ring-primary"
        tabIndex={0}
        role="application"
        aria-label="Navegador temporal de LinkedIn; haz clic dentro y escribe para controlarlo"
        onKeyDown={handleKey}
        onWheel={handleWheel}
      >
        {image ? (
          <img
            ref={imageRef}
            src={image}
            alt="Pantalla del navegador temporal de LinkedIn"
            draggable={false}
            onMouseDown={beginScreenGesture}
            onMouseUp={endScreenGesture}
            className="block w-full h-auto cursor-crosshair select-none"
          />
        ) : (
          <div className="aspect-video flex items-center justify-center text-sm text-base-content/60">
            {status === "loading" || status === "finishing" ? "Conectando con LinkedIn…" : status === "expired" ? "La sesión temporal venció." : "No se pudo cargar la pantalla."}
          </div>
        )}
      </div>
      <p className="text-xs text-base-content/50">Haz clic en la pantalla para enfocar un campo; luego escribe o usa Tab y Enter. La pantalla y las acciones solo se comparten dentro de tu sesión iniciada en Linki.</p>
      {status === "expired" && <p className="text-sm text-warning">Vuelve a iniciar el acceso temporal desde Ajustes.</p>}
      {status === "error" && <p className="text-sm text-error">No se pudo conectar con el navegador. Actualiza la pantalla para reintentar.</p>}
      <div className="modal-action mt-0">
        <button type="button" onClick={() => void loadScreen()} disabled={busy} className="px-3 py-1.5 rounded-lg text-sm border border-base-300 hover:bg-base-300/50">Actualizar</button>
        <button type="button" onClick={() => void cancel()} className="px-3 py-1.5 rounded-lg text-sm text-base-content/60 hover:bg-base-300/50">Cerrar acceso temporal</button>
      </div>
    </div>
  );
}
