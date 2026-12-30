import CoverPicture from '../covers/CoverPicture';

// What a card on the Routines and Programs tabs is pictured by: its exercises' drawings, and before them its
// creator's cover photo when it has one, small enough that Start stays where it is (Nate, 2026-12-30). A line and
// more room than between two drawings set the photo apart. The photo stays put and the drawings scroll up to the line.
//
// With no photo here (none, or offline one this device has never shown) the row is the drawings alone, as on a
// card without one: the line belongs to the photo (index.css), so it goes with it.
export default function CardPictures({ cover, children }) {
  if (!cover) return children;
  return (
    <div className="card-pictures">
      <CoverPicture cover={cover} size="small" className="card-cover" />
      {children}
    </div>
  );
}
