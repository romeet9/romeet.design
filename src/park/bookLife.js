// The book chapter: the levitating notebook in the hall opens and its pages are the four case-study boards.
//   chapter share c (0..1, scroll progress between BEAT.HALL_END and BEAT.BOOK_OPEN_START)
//   -> the book's life t (0..1), shared by the camera (CameraRig.jsx) and the book (OpenBook.jsx):
//        t 0.00 - 0.12  the notebook turns toward you and settles at reading height (the lens narrows)
//        t 0.12 - 0.24  the cover opens on the first two boards
//        t 0.50 - 0.71  the leaf turns: the second two boards
//   c 0.00 - 0.74 plays the life forward, 0.74 - 0.80 holds the last spread, 0.80 - 1.00 plays it backwards (leaves turn back,
//   the cover closes, the book goes home) while the camera lets go and the walk to the subway door begins.
export const READ_FWD = 0.74
export const READ_END = 0.8
export const BOOK_PX = 3200 // px of scroll for the whole chapter
export const bookLife = (c) => {
  if (c <= 0) return 0
  if (c < READ_FWD) return c / READ_FWD
  if (c < READ_END) return 1
  return Math.max(0, 1 - (c - READ_END) / (1 - READ_END))
}
export const BOOK_W = 0.34 //      page width (m), also used by the camera to frame the open spread
export const BOOK_H = (0.34 - 0.003) * (1447 / 2048) + 0.006 //  page height (m): the leaf is exactly the case-study boards' proportions (2048 x 1447)
export const READ_SCALE = 1.25 //  how much bigger the book is while it is read
