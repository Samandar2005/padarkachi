import { telegramLaunch } from "@/components/telegram/launch";
import { withWebApp } from "@/components/telegram/web-app";
import type { OrderLocation } from "@/server/admin-types";
import { readLocation } from "./order-logic";

// Asks the device where it is. Call only in answer to a tap.

export type Located =
  | { ok: true; location: OrderLocation }
  /** `openSettings` is there when Telegram can show where to allow it. */
  | { ok: false; openSettings: (() => void) | null };

/** How long Telegram's script and its location manager may take. */
const START = 5_000;
/** How long the device may look. */
const SEARCH = 15_000;
/** How long the customer may think about the permission. */
const ANSWER = 60_000;

const refused: Located = { ok: false, openSettings: null };

function found(lat: number, lng: number): Located {
  const location = readLocation({ lat, lng });
  return location ? { ok: true, location } : refused;
}

function fromBrowser(): Promise<Located> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(refused);
    // The browser's own limit does not run while it asks for permission.
    const timer = setTimeout(() => resolve(refused), ANSWER);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        clearTimeout(timer);
        resolve(found(coords.latitude, coords.longitude));
      },
      () => {
        clearTimeout(timer);
        resolve(refused);
      },
      { enableHighAccuracy: true, timeout: SEARCH, maximumAge: 0 },
    );
  });
}

/** Null when this Telegram cannot tell, and the browser is asked instead. */
function fromTelegram(): Promise<Located | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (result: Located | null) => {
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    let timer = setTimeout(() => finish(null), START);
    withWebApp((app) => {
      const manager = app.LocationManager;
      if (done) return;
      if (!manager || !app.isVersionAtLeast("8.0")) return finish(null);
      const ask = () => {
        if (done) return;
        if (!manager.isLocationAvailable) return finish(null);
        clearTimeout(timer);
        timer = setTimeout(() => finish(refused), ANSWER);
        manager.getLocation((data) => {
          if (data) return finish(found(data.latitude, data.longitude));
          const denied =
            manager.isAccessRequested && !manager.isAccessGranted;
          finish({
            ok: false,
            openSettings: denied ? () => manager.openSettings() : null,
          });
        });
      };
      // A second `init` would never call back.
      if (manager.isInited) ask();
      else manager.init(ask);
    });
  });
}

export async function askLocation(): Promise<Located> {
  return (telegramLaunch && (await fromTelegram())) || fromBrowser();
}
