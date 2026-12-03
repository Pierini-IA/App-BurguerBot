"use client";

import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { CircleCheck, Copy, Eye, EyeOff, Loader2, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { HelpHint } from "@/components/ui/help-hint";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Campo, ariaCampo } from "@/components/admin/gestion/piezas";
import { mercadoPagoApi, type ConexionMercadoPago, type GuardarMercadoPago } from "@/lib/api/mercado-pago";
import { getErrorMessage } from "@/lib/api/axios";

/**
 * Configuración › Mercado Pago (ADR-021). El local pega su access token y, si quiere, la clave
 * secreta de webhooks; con la cuenta conectada y prendida el bot ofrece pagar con un link de
 * Mercado Pago en el chat. La plata va directo a la cuenta del local.
 *
 * Vive dentro del form principal de la configuración pero se guarda aparte (sus propios
 * botones; Enter en sus campos guarda esto y no la configuración). El token nunca vuelve del
 * backend: solo `conectado` y los últimos 4.
 */

const ID_TOKEN = "cfg-mp-token";
const ID_SECRETO = "cfg-mp-secreto";
const ID_ACTIVO = "cfg-mp-activo";
const ID_URL = "cfg-mp-webhook";

/** Mismo criterio que el backend: sin espacios y con un largo mínimo. */
function validarToken(token: string): string | undefined {
  if (/\s/.test(token)) return "El token no lleva espacios: copialo de nuevo desde Mercado Pago";
  if (token.length < 20) return "El token parece incompleto: copialo entero desde Mercado Pago";
  return undefined;
}

export function MercadoPagoConexion({
  webhookUrl,
  onCopiar,
}: {
  /** URL que Mercado Pago notifica (la misma que va en cada link como `notification_url`). */
  webhookUrl: string;
  onCopiar: (valor: string) => void;
}) {
  const [conexion, setConexion] = useState<ConexionMercadoPago | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [secreto, setSecreto] = useState("");
  const [verToken, setVerToken] = useState(false);
  const [errorToken, setErrorToken] = useState<string | undefined>();
  const [guardando, setGuardando] = useState(false);
  const [confirmarDesconexion, setConfirmarDesconexion] = useState(false);

  const cargar = useCallback(async (signal?: AbortSignal) => {
    setCargando(true);
    setErrorCarga(null);
    try {
      setConexion(await mercadoPagoApi.get({ signal }));
    } catch (e) {
      if (signal?.aborted) return;
      setErrorCarga(getErrorMessage(e) || "No se pudo cargar la conexión con Mercado Pago");
    } finally {
      if (!signal?.aborted) setCargando(false);
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    void cargar(ctrl.signal);
    return () => ctrl.abort();
  }, [cargar]);

  const enviar = async (cambios: GuardarMercadoPago, exito: string) => {
    setGuardando(true);
    try {
      const actualizada = await mercadoPagoApi.guardar(cambios);
      setConexion(actualizada);
      setToken("");
      setSecreto("");
      toast.success(exito);
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo guardar la conexión con Mercado Pago");
    } finally {
      setGuardando(false);
    }
  };

  const conectado = conexion?.conectado === true;
  const sucio = token.trim() !== "" || secreto.trim() !== "";

  const guardar = async () => {
    if (guardando || !sucio) return;
    const t = token.trim();
    const error = t ? validarToken(t) : !conectado ? "Pegá el access token para conectar" : undefined;
    if (error) {
      setErrorToken(error);
      return;
    }
    setErrorToken(undefined);
    const cambios: GuardarMercadoPago = {};
    if (t) cambios.accessToken = t;
    if (secreto.trim()) cambios.webhookSecret = secreto.trim();
    if (!conectado) cambios.activo = true;
    await enviar(cambios, conectado ? "Datos de Mercado Pago actualizados" : "Mercado Pago conectado");
  };

  const cambiarActivo = (activo: boolean) =>
    void enviar({ activo }, activo ? "Mercado Pago activado en el chat" : "Mercado Pago pausado en el chat");

  const desconectar = async () => {
    setGuardando(true);
    try {
      setConexion(await mercadoPagoApi.desconectar());
      setToken("");
      setSecreto("");
      toast.success("Mercado Pago desconectado");
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo desconectar Mercado Pago");
    } finally {
      setGuardando(false);
      setConfirmarDesconexion(false);
    }
  };

  // Los campos viven dentro del form principal: Enter guarda esto y no la configuración.
  const alTeclear = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void guardar();
    }
  };

  if (cargando) {
    return <Skeleton className="h-40 rounded-lg" role="status" aria-label="Cargando la conexión con Mercado Pago" />;
  }

  if (errorCarga || !conexion) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <p className="text-destructive">{errorCarga ?? "No se pudo cargar la conexión con Mercado Pago"}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void cargar()}>
          Reintentar
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4" data-testid="mercado-pago">
      <div
        role="status"
        className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/50 px-4 py-3 text-sm"
      >
        {conectado ? (
          <>
            <CircleCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span className="font-medium text-foreground">Cuenta conectada</span>
            {conexion.tokenUltimos4 ? (
              <span className="text-muted-foreground">
                · token terminado en <span className="font-mono">{conexion.tokenUltimos4}</span>
              </span>
            ) : null}
          </>
        ) : (
          <>
            <Unplug className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="text-foreground">Sin conectar: el bot no ofrece Mercado Pago.</span>
          </>
        )}
      </div>

      {conectado ? (
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <Label htmlFor={ID_ACTIVO}>Ofrecer Mercado Pago en el chat</Label>
            <p id={`${ID_ACTIVO}-ayuda`} className="mt-1 text-sm text-muted-foreground">
              El bot suma Mercado Pago a los medios de pago y le manda el link al cliente al cerrar el pedido.
            </p>
          </div>
          <Switch
            id={ID_ACTIVO}
            checked={conexion.activo}
            onCheckedChange={cambiarActivo}
            disabled={guardando}
            aria-describedby={`${ID_ACTIVO}-ayuda`}
          />
        </div>
      ) : null}

      <Campo
        id={ID_TOKEN}
        label="Access token de Mercado Pago"
        error={errorToken}
        descripcion={
          <span className="inline-flex flex-wrap items-center gap-1">
            {conectado
              ? "Ya hay un token guardado. Dejalo vacío para no cambiarlo."
              : "En Mercado Pago › Tus integraciones › Credenciales de producción."}
            <HelpHint label="Dónde encuentro el access token">
              Entrá a mercadopago.com.ar/developers › Tus integraciones, abrí tu aplicación (o creá una) y en
              Credenciales de producción copiá el Access token. Empieza con APP_USR-. Es secreto: no lo compartas.
            </HelpHint>
          </span>
        }
      >
        <div className="flex items-center gap-2">
          <Input
            type={verToken ? "text" : "password"}
            autoComplete="off"
            spellCheck={false}
            placeholder={conectado ? `•••• ${conexion.tokenUltimos4 ?? ""} (guardado)` : "APP_USR-…"}
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              if (errorToken) setErrorToken(undefined);
            }}
            onKeyDown={alTeclear}
            className="min-w-0 font-mono text-[13px]"
            {...ariaCampo(ID_TOKEN, errorToken, true)}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setVerToken((v) => !v)}
            aria-pressed={verToken}
            aria-label={verToken ? "Ocultar el token" : "Ver el token"}
          >
            {verToken ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          </Button>
        </div>
      </Campo>

      <Campo
        id={ID_SECRETO}
        label="Clave secreta de webhooks (opcional)"
        descripcion={
          <span className="inline-flex flex-wrap items-center gap-1">
            {conexion.webhookSecretConfigurado
              ? "Ya hay una clave guardada. Dejala vacía para no cambiarla."
              : "Con ella verificamos que cada aviso de pago venga de Mercado Pago."}
            <HelpHint label="Para qué sirve la clave secreta">
              En Tus integraciones › Webhooks pegá la URL de abajo, marcá el evento Pagos y guardá: Mercado Pago te
              muestra una clave secreta. Con la clave, los avisos sin firma válida se rechazan. Sin clave igual
              funciona: cada pago se consulta a Mercado Pago antes de marcarlo como pagado.
            </HelpHint>
          </span>
        }
      >
        <Input
          type={verToken ? "text" : "password"}
          autoComplete="off"
          spellCheck={false}
          placeholder={conexion.webhookSecretConfigurado ? "•••••••• (guardada)" : undefined}
          value={secreto}
          onChange={(e) => setSecreto(e.target.value)}
          onKeyDown={alTeclear}
          className="font-mono text-[13px]"
          {...ariaCampo(ID_SECRETO, undefined, true)}
        />
      </Campo>

      <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/50 p-4">
        <div className="flex items-center gap-1">
          <Label htmlFor={ID_URL} className="text-sm font-semibold">
            URL de notificaciones
          </Label>
          <HelpHint label="Para qué es la URL de notificaciones">
            Cada link de pago ya le avisa a esta URL cuando el cliente paga, sin que hagas nada. Pegala en Tus
            integraciones › Webhooks solo si querés usar la clave secreta.
          </HelpHint>
        </div>
        <div className="flex items-center gap-2">
          <Input id={ID_URL} readOnly value={webhookUrl} className="min-w-0 font-mono text-[13px]" />
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => onCopiar(webhookUrl)}
            aria-label="Copiar la URL de notificaciones de Mercado Pago"
          >
            <Copy aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {conectado ? (
          <Button
            type="button"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            disabled={guardando}
            onClick={() => setConfirmarDesconexion(true)}
          >
            Desconectar
          </Button>
        ) : null}
        <Button type="button" variant="outline" disabled={!sucio || guardando} onClick={() => void guardar()}>
          {guardando ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {conectado ? "Guardar datos de Mercado Pago" : "Conectar Mercado Pago"}
        </Button>
      </div>

      <AlertDialog open={confirmarDesconexion} onOpenChange={setConfirmarDesconexion}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Desconectar Mercado Pago?</AlertDialogTitle>
            <AlertDialogDescription>
              Se borra el token guardado y el bot deja de ofrecer Mercado Pago. Los pedidos ya cobrados no cambian; los
              links que ya se mandaron dejan de marcarse como pagados solos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={guardando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={guardando}
              onClick={(e) => {
                e.preventDefault();
                void desconectar();
              }}
            >
              Desconectar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
