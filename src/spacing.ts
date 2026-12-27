/**
 * Distances between lines on which parts have to agree that do not use each
 * other: placement leaves room for the lines that arrows may run on and
 * asking sets them (DD-141); the routing keeps lines from running close
 * beside each other and so does the evening of the lines (DD-142).
 */

/** Distance between two parallel lines that arrows may run on */
export const TRACK_PITCH = 12;

/** Least distance between such a line and a box */
export const TRACK_MARGIN = 12;

/** Lines closer than this run close beside each other (as tools/readability.mjs counts them) */
export const CLOSE_RUN_GAP = 16;

/** Lines that run close for this long in opposite directions run against each other */
export const CLOSE_RUN_LENGTH = 40;
