// The quadrupole's dimensions, in millimeters. s runs along the flight, 0 at the front of the rods.
// The field tables in rod-fields.js belong to these dimensions: after a change here, the fields have to be solved again.
export const DIM = {
  r0: 4,               // axis to the nearest point of a rod
  rodR: 4.592,         // rod radius, 1.148 r0
  rodL: 79.6,          // rod length
  birth: -5.8,         // where the ions start
  plate: -4.8,         // entrance plate, front and back
  plateBack: -4,
  holeR: 1.2,          // radius of the hole in it
  exit: 83.6,          // front of the square box around the detector
  exitBack: 84.4,      // back of its front plate
  exitR: 3.6,          // radius of its hole
  box: 7.6,            // half the box's width
  boxIn: 7.2,          // the same, inside
  boxEnd: 89.4,        // back of the box
  detector: 89,        // front of the detector plate
  detectorR: 3.6,
  // Only for the picture: a chamber with light panels, so there is something to see by.
  housingR: 30,
  chamberEnd: 112
};
DIM.rodD = DIM.r0 + DIM.rodR;  // axis to rod center
