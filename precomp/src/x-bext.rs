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
                // among the policy moves, choose the one with the most traps:
                // the share of the human's replies that are mistakes
                // (black wins: 2 points, draw from a lost position: 1 point)
                let mut pick: Option<usize> = None;
                let mut best = -1.0f64;
                for (i, &nb) in bs.iter().enumerate() {
                    if oracle[nb] != target { continue }
                    let score = if d % 2 == 1 { 0.0 } else if let Result::Unknown(rs) = nb.next() {
                        let mut pts = 0u32;
                        for &r in rs.iter() {
                            let v = oracle[r];
                            if v >= 0 && v % 2 == 1 { pts += 2 } else if v == -1 && d != -1 { pts += 1 }
                        }
                        pts as f64 / rs.len() as f64
                    } else { 0.0 };
                    let score = score + if vw.contains(nb) { 1e-9 } else { 0.0 };
                    if score > best { best = score; pick = Some(i) }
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
