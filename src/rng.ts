import type { Rng } from "./core/model.ts";

/** Fair random numbers from 0 up to 1, from the system's secure source. */
export const cryptoRng: Rng = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
