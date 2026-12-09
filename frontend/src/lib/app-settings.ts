import { DEFAULT_APP_TITLE, DEFAULT_TIME_ZONE } from "../../../shared/display-settings.ts";

export const appTitle = import.meta.env.VITE_APP_TITLE || DEFAULT_APP_TITLE;
export const appTimeZone = import.meta.env.VITE_TIME_ZONE || DEFAULT_TIME_ZONE;
