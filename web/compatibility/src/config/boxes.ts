// The window sizes desktops are given: plain sizes, which the suite's areas and the desktop device's
// screen sizing both read.

export type Box = readonly [width: number, height: number];
export const PHONE: Box = [390, 844];
export const LANDSCAPE: Box = [844, 390];
export const TABLET: Box = [820, 1180];
/** A tablet as a real window can show it: a screen is rarely 1180 tall. */
export const SHORT_TABLET: Box = [820, 900];
export const DESKTOP: Box = [1280, 800];
