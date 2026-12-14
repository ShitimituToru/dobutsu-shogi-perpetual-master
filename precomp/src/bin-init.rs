extern crate precomp;
use precomp::board::{Board, Result};
fn main(){ let b=Board::init().normalize(); println!("{:015x}", b.0);
 if let Result::Unknown(bs)=b.next(){ for nb in bs { println!("{:015x}", nb.0);} } }
