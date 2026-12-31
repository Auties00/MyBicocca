// What the suite's tests take from the platforms: their real leases, the end of what a process leaves, and how iOS
// says that a touch had no answer. Here alone, so that a platform's files can change without a test of the suite's.
export { lease as onAndroid } from '../android/lease.ts';
export { lease as onDesktop } from '../desktop/lease.ts';
export { onExit } from '../desktop/processes.ts';
export { noAnswer } from '../ios/touchBound.ts';
