import { z } from 'zod';

/** Turn of a time chart's x labels in degrees, or `auto`: turn only when flat labels would overlap. */
export const xLabelAngleSchema = z.union([z.literal('auto'), z.literal(0), z.literal(30), z.literal(45), z.literal(60), z.literal(90)]);

export const X_LABEL_ANGLE_HINT = ' Optional xLabelAngle (auto by default, or 0, 30, 45, 60, 90 degrees) turns crowded time labels; leave it auto unless labels must always be turned.';
