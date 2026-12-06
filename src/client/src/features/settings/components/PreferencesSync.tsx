"use client";

import { useEffect } from "react";
import { applyPreferences, subscribePreferences } from "../store";

/** Keeps `<html>` current on every page; mounted once in the root layout. */
export function PreferencesSync() {
  useEffect(() => {
    applyPreferences();
    return subscribePreferences(() => {});
  }, []);
  return null;
}
