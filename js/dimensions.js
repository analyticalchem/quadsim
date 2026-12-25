// The quadrupole's dimensions, in millimeters. s runs along the flight, 0 at the front of the rods.
// The field tables in rod-fields.js belong to these dimensions: after a change here, the fields have to be solved again.
export const DIM = {
  r0: 4,               // axis to the nearest point of a rod
  rodR: 4.592,         // rod radius, 1.148 r0
  rodL: 79.6,          // rod length
  birth: -12.8,        // where the ions start: 1 mm in front of the cone
  plate: -4.8,         // entrance plate, front and back
  plateBack: -4,
  holeR: 5,            // radius of the hole in it: the inside of the cone's base
  plateR: 17,          // the plate's edge, for the picture: its field is solved as if it had none
  tip: -11.8,          // skimmer cone on the plate's front: its tip
  lip: .65,            // radius of the hole in the tip
  coneR: 5.5,          // the cone's outer radius at the plate
  wall: .5,            // its wall there
  exit: 83.6,          // front of the round can around the detector
  exitBack: 84.4,      // back of its front plate
  exitR: 3.6,          // radius of its hole
  can: 7.6,            // the can's radius
  canIn: 7.2,          // the same, inside
  canEnd: 89.4,        // back of the can
  detector: 89,        // front of the detector plate
  detectorR: 3.6,
  // Only for the picture: a chamber with light panels, so there is something to see by.
  housingR: 30,
  chamberEnd: 112
};
/** The skimmer cone's profile, outside and inside: [radius, s] from the tip to the plate. */
DIM.cone = (n = 48) => [[DIM.lip + .1, DIM.coneR], [DIM.lip, DIM.coneR - DIM.wall]].map(([a, b]) => Array.from({ length: n + 1 }, (_, i) => [a + (b - a) * (i / n) ** 1.3, DIM.tip + (DIM.plate - DIM.tip) * i / n]));
DIM.rodD = DIM.r0 + DIM.rodR;  // axis to rod center
