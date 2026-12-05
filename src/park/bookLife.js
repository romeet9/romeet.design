// The book chapter: the levitating notebook in the hall opens and the Weft case study is written onto its pages.
//   chapter share c (0..1, scroll progress between BEAT.HALL_END and BEAT.BOOK_OPEN_START)
//   -> the book's life t (0..1), shared by the camera (CameraRig.jsx) and the book (OpenBook.jsx):
//        t 0.00 - 0.12  the notebook turns toward you and settles at reading height (the lens narrows)
//        t 0.12 - 0.24  the cover opens (the first spread is written in over 0.15 - 0.31)
//        t 0.32 - 1.00  four leaves turn one after another; each new spread is written in as it settles
//   c 0.00 - 0.74 plays the life forward, 0.74 - 0.80 holds the last spread, 0.80 - 1.00 plays it backwards (leaves turn back,
//   the cover closes, the book goes home) while the camera lets go and the walk to the subway door begins.
export const READ_FWD = 0.74
export const READ_END = 0.8
export const BOOK_PX = 3600 // px of scroll for the whole chapter
export const bookLife = (c) => {
  if (c <= 0) return 0
  if (c < READ_FWD) return c / READ_FWD
  if (c < READ_END) return 1
  return Math.max(0, 1 - (c - READ_END) / (1 - READ_END))
}
export const BOOK_W = 0.28 //      page width (m), also used by the camera to frame the open spread
export const BOOK_H = 0.36 //      page height (m): portrait pages, so each page has room for large type
export const READ_SCALE = 1.25 //  how much bigger the book is while it is read
