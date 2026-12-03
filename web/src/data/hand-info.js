// Copy for the clickable parts of the hand.
//
// Printed parts describe the real InMoov geometry in hardware/Right_Hand_Parts.
// Bought parts (servos, boards) describe the components in the bill of
// materials. Every figure traces to README.md or hardware/pcb/bom.csv.

export const HAND_INFO = {
  shell: {
    kind: 'Printed · PLA',
    title: 'Forearm shell',
    body: 'The forearm is a barrel printed in four half-shells across two sections, closed by an end cap. The deep halves form the back of the arm; the shallow palm-side halves lift off to expose the servo bed, which is how the arm is shown in the build photos.',
    why: 'Everything that drives the hand lives in here. Putting the motors in the forearm rather than the fingers is how the human hand solves the same problem — the muscles that curl your fingers sit in your forearm, not your palm.',
    facts: [['Sections', '2'], ['Half-shells', '4'], ['Wall', '≈ 2 mm'], ['Material', 'Silk PLA']],
  },
  wristrot: {
    kind: 'Printed · PLA',
    title: 'Wrist rotation housing',
    body: 'The 74 mm cylinder between the palm and the forearm shells, printed as two bands, with an octagonal turntable on top that carries the wrist hinge. All ten tendons pass up through its centre.',
    why: 'Routing every line through the axis of rotation is what lets the wrist turn without changing tendon length -- a line on the axis neither stretches nor slackens as the joint rotates, so turning the wrist does not curl the fingers.',
    facts: [['Length', '74 mm'], ['Diameter', '≈ 63 mm'], ['Tendons through', '10'], ['Source', 'Modelled from build photos']],
  },
  servobed: {
    kind: 'Printed · PLA',
    title: 'Servo bed plate',
    body: 'Three printed cross plates span the forearm. Each servo is screwed to the front face of the plate above and the plate below it by its mounting ears, so the five servos hang in two tiers: three above, two below.',
    why: 'A servo pulling a tendon pushes back on whatever holds it with the same torque. The plates carry that reaction into the shell walls through keyed ends instead of leaving it on four small screws.',
    facts: [['Plates', '3'], ['Tiers', '3 + 2'], ['Source', 'Modelled from build photos']],
  },
  spool: {
    kind: 'Printed · PLA',
    title: 'Tendon spool',
    body: 'A grooved spool screwed to each servo horn. Two braided lines are tied through the horn and wound in opposite directions, so turning the servo one way reels in the flexor and pays out the extensor.',
    why: 'Spool radius sets the trade between force and travel. At about 13 mm, the 180 degrees of servo travel winds roughly 40 mm of line -- enough to close a finger -- while the MG996R can still pull about 8 kg of line tension at stall on 6 V.',
    facts: [['Diameter', '30 mm'], ['Groove radius', '≈ 13 mm'], ['Lines', '2, opposite wind']],
  },
  tendon: {
    kind: 'Bought · Transmission',
    title: 'Tendons',
    body: 'Ten braided lines, two per finger: from each spool up through the wrist housing, across the wrist hinge and through the palm channels into the finger. The flexor runs up the palm face of the digit; the extensor up the back.',
    why: 'A pair of lines on one spool makes the finger bidirectional without a return spring: the servo drives it closed and drives it open, so the finger holds any position the servo does.',
    facts: [['Lines', '10'], ['Per finger', '2'], ['Material', 'Braided, 50 lb']],
  },
  wrist: {
    kind: 'Printed · PLA',
    title: 'Wrist plates',
    body: 'Two stacked plates carry the wrist joint and anchor the tendon routing as it crosses from the forearm into the palm.',
    why: 'Every tendon changes direction here. The plates hold that turn at a fixed radius so the line length stays constant as the wrist moves, which keeps finger position independent of wrist angle.',
    facts: [['Parts', '2'], ['Function', 'Joint + routing']],
  },
  palm: {
    kind: 'Printed · PLA',
    title: 'Back-of-hand covers',
    body: 'Three panels that close the back of the hand: the main panel with the InMoov name embossed in it, which the index and middle fingers leave from, and two angled panels for the ring and little fingers. Each is held by black socket screws.',
    why: 'Splitting the back into panels that follow the knuckle line is what lets each finger leave the palm at its own height -- the little finger a full 20 mm below the middle -- the way a human hand does.',
    facts: [['Panels', '3'], ['Span', '94 × 112 mm'], ['Fixing', 'Socket screws']],
  },
  palmbody: {
    kind: 'Printed · PLA',
    title: 'Palm body',
    body: 'The block the fingers pivot in and the back covers screw onto, with a socket in its top edge for each finger. On the palm face, two diagonal channels carry tendons over turning pins, and a window shows the thumb line.',
    why: 'Every tendon has to change direction inside the palm to reach its finger. The pins hold each turn at a fixed radius, so the line slides rather than sawing through the plastic. Modelled from the build photos; the body is not among the print files.',
    facts: [['Finger sockets', '4'], ['Tendon channels', '2 + thumb'], ['Source', 'Modelled from build photos']],
  },
  digit: {
    kind: 'Printed · PLA',
    title: 'Finger',
    body: 'Three phalanges, two link pieces and a domed tip, printed as a plate of loose parts and pinned together through moulded bores with black socket screws. One braided line runs up the palm face to curl the finger; its partner runs up the back to straighten it.',
    why: 'Tendon drive means one servo per finger and no motor in the digit itself. The finger stays slim and light, and a jam bends the line rather than stripping a gearbox.',
    facts: [['Phalanges', '3'], ['Joints', '3, screw-pinned'], ['Lines', '2 per finger']],
  },
  cover: {
    kind: 'Printed · PLA',
    title: 'Finger cover',
    body: 'A shell that closes the top of each digit over the tendon channel and the joint hardware.',
    why: 'It keeps the line from jumping its channel under load, and gives the finger a continuous surface to press against an object rather than an open cavity.',
    facts: [['Per hand', '5'], ['Fit', 'Snap over knuckle']],
  },
  bracket: {
    kind: 'Printed · PLA',
    title: 'Controller bracket',
    body: 'A printed frame that holds the analog board and the ESP32-S3 against the back wall of the forearm, above the servo bed and behind the tendon run.',
    why: 'Fixing the board mechanically keeps the electrode leads still. At a gain of 990 any cable movement shows up in the signal as motion artifact.',
    facts: [['Mounts', 'AFE board + ESP32-S3'], ['Location', 'Back wall, upper forearm']],
  },
  mg996r: {
    kind: 'Bought · Actuation',
    title: 'MG996R servo',
    body: 'Standard-size metal-gear servo, one per finger, bolted into the two-tier printed bed — three above, two below — with a printed spool on each horn. Each spool winds two braided lines in opposite directions, so one servo both curls and straightens its finger.',
    why: 'Metal gears because a finger stalling against an object is routine, not exceptional. PWM travel limits are clamped in firmware so a jammed finger cannot drive the servo into a stall.',
    facts: [['Count', '5'], ['Size', '40.7 × 19.7 × 42.9 mm'], ['Torque', '11 kg·cm @ 6 V'], ['Control', '50 Hz PWM']],
  },
  pcb: {
    kind: 'Bought · Analog',
    title: 'Analog front-end board',
    body: 'A custom two-layer board carrying the whole six-stage front end: instrumentation amplifier, two active filters, a second gain stage, a precision rectifier and the envelope smoother.',
    why: 'At a cascade gain of 990 the layout is a circuit element. A ground plane keeps return currents short, and separate analog and digital grounds joined at exactly one point prevent a loop that would act as an antenna.',
    facts: [['Size', '80 × 60 mm'], ['Layers', '2'], ['Components', '≈ 40']],
  },
  esp32: {
    kind: 'Bought · Compute',
    title: 'ESP32-S3',
    body: 'Samples the envelope above 900 Hz on a 12-bit ADC, applies a moving average, compares against a calibrated threshold, and drives five PWM channels.',
    why: 'The analog chain reduces a microvolt signal to a clean voltage proportional to effort, but deciding when that counts as intent is a software problem that needs tuning per person and per session. Onboard radio is what makes the hand wireless.',
    facts: [['ADC', '12-bit SAR'], ['Sampling', '> 900 Hz'], ['PWM', '5 channels'], ['Radio', 'Wi-Fi + BLE']],
  },
};
