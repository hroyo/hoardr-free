import { DeviceLocationError, toApproximate, type DeviceArea } from "./device-location-shared";

export { DeviceLocationError } from "./device-location-shared";
export type { DeviceArea, DeviceLocationErrorCode } from "./device-location-shared";

export async function openDeviceLocationSettings(): Promise<void> {
  // Site permissions live in the browser's own UI; there is no settings deep link.
}

/** Browser "use my area" read: low-accuracy, 5-minute cache, 12s bound. */
export async function readApproximateArea(): Promise<DeviceArea> {
  if (!("geolocation" in navigator)) {
    throw new DeviceLocationError("unavailable", "This browser can't share location. Type a neighborhood instead.");
  }

  const position = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      maximumAge: 300_000,
      timeout: 12_000
    });
  }).catch((cause: GeolocationPositionError) => {
    if (cause.code === cause.PERMISSION_DENIED) {
      throw new DeviceLocationError(
        "denied",
        "Location is blocked for this site — allow it in the browser's address bar, or type a neighborhood instead."
      );
    }
    throw new DeviceLocationError("unavailable", "Couldn't get a location fix. Type a neighborhood instead.");
  });

  return {
    latitude: toApproximate(position.coords.latitude),
    longitude: toApproximate(position.coords.longitude)
  };
}

/** No geocoder in the browser bundle — the typed text still lands as a
 * name-only want query. */
export async function findAreaByName(_query: string): Promise<DeviceArea | null> {
  return null;
}
