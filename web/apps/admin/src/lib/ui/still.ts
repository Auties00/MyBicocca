/** Whether someone asked their computer for less motion. */
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
