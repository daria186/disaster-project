import type { DamageType } from "./model";
import debris from "../assets/damage/debris.svg";
import treeFalls from "../assets/damage/fallen-trees.svg";
import flooding from "../assets/damage/flooding.svg";
import washouts from "../assets/damage/washouts.svg";
import debrisRaw from "../assets/damage/debris.svg?raw";
import treeFallsRaw from "../assets/damage/fallen-trees.svg?raw";
import floodingRaw from "../assets/damage/flooding.svg?raw";
import washoutsRaw from "../assets/damage/washouts.svg?raw";

/** Damage-type icon URLs (dark, for the side panel), from the Figma frame. */
export const DAMAGE_ICON_URLS: Record<DamageType, string> = {
  debris,
  tree_falls: treeFalls,
  flooding,
  washout: washouts,
};

/** Raw SVG markup of the same icons, used to draw the map pins. */
export const DAMAGE_ICON_SVGS: Record<DamageType, string> = {
  debris: debrisRaw,
  tree_falls: treeFallsRaw,
  flooding: floodingRaw,
  washout: washoutsRaw,
};
