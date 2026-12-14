// AI plays black (first), human plays white with any move.
// Black node policy: a child with oracle == depth-1 (win fastest / lose slowest), or draw child if draw.
// Output: for each black-to-move node (excluding depth<=3 wins): hex depth idx
#[macro_use]
extern crate precomp;
use precomp::{In, Out};
use precomp::board::{Board, Result};
use precomp::board_collection::{BoardSet, BoardMap};

fn main() {
    let mut oracle = BoardMap::new();
    In::each(|b, depth, _| { oracle[b] = depth; });
    log!("loaded {}", oracle.len());
    let mut out = Out::new();
    let mut vb = BoardSet::new(); let mut vw = BoardSet::new();
    let mut stack = vec![(Board::init().normalize(), true)];
    let (mut nb_black, mut nb_white, mut stored) = (0u64, 0u64, 0u64);
    let mut cls = [0u64; 3];
    while let Some((b, black)) = stack.pop() {
        { let v = if black { &mut vb } else { &mut vw }; if v.contains(b) { continue } v.insert(b); }
        let d = oracle[b];
        if let Result::Unknown(bs) = b.next() {
            if black {
                nb_black += 1;
                let target = if d == -1 { -1 } else { d - 1 };
                // prefer an already-visited child to keep the set small
                let mut pick: Option<usize> = None;
                for (i, &nb) in bs.iter().enumerate() {
                    if oracle[nb] == target {
                        if pick.is_none() { pick = Some(i) }
                        if vw.contains(nb) { pick = Some(i); break }
                    }
                }
                let i = pick.expect("no policy move");
                if d == -1 { cls[2] += 1 } else if d % 2 == 1 { cls[0] += 1 } else { cls[1] += 1 }
                if !(d >= 0 && d % 2 == 1 && d <= 3) {
                    out!(out, "{:015x} {} {}\n", b.0, d, i);
                    stored += 1;
                }
                stack.push((bs[i], false));
            } else {
                nb_white += 1;
                for &nb in bs.iter() { stack.push((nb, true)) }
            }
        }
    }
    log!("black nodes {} (win {} lose {} draw {}) white nodes {} stored {}", nb_black, cls[0], cls[1], cls[2], nb_white, stored);
}
