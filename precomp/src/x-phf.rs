// Build a 3-hash perfect-hash table for b3.txt (hex depth idx).
// slot value = v*3 + assign, v = class*38 + idx
// class: win odd d>=5 -> (d-5)/2 ; lose even d>=2 -> 85+(d-2)/2 ; draw -> 171
// Output (stdout, binary): u32 p0,p1,p2, then (p0+p1+p2) u16 LE slots
use std::io::{self, BufRead, Write, BufWriter};

fn is_prime(n: u64) -> bool { if n < 2 {return false} let mut i=2; while i*i<=n { if n%i==0 {return false} i+=1 } true }
fn next_prime(mut n: u64) -> u64 { while !is_prime(n) { n += 1 } n }

fn main() {
    let stdin = io::stdin();
    let mut keys: Vec<u64> = vec![]; let mut vals: Vec<u16> = vec![];
    for line in stdin.lock().lines() {
        let line = line.unwrap(); let mut it = line.split(' ');
        let b = u64::from_str_radix(it.next().unwrap(), 16).unwrap();
        let d: i32 = it.next().unwrap().parse().unwrap();
        let idx: u16 = it.next().unwrap().parse().unwrap();
        assert!(idx < 38);
        let c: u16 = if d == -1 { 171 } else if d % 2 == 1 { assert!(d >= 5); ((d-5)/2) as u16 } else { assert!(d >= 2); 85 + ((d-2)/2) as u16 };
        keys.push(b); vals.push(c*38+idx);
    }
    let n = keys.len() as u64;
    eprintln!("keys {}", n);
    let mut base = n * 124 / 300;
    loop {
        let p0 = next_prime(base); let p1 = next_prime(p0+1); let p2 = next_prime(p1+1);
        let ps = [p0, p1, p2]; let total = (p0+p1+p2) as usize;
        let hs = |k: u64| -> [usize;3] { [(k%p0) as usize, (p0 + k%p1) as usize, (p0+p1 + k%p2) as usize] };
        let mut cnt = vec![0u32; total]; let mut xr = vec![0u64; total];
        for &k in &keys { for h in hs(k).iter() { cnt[*h]+=1; xr[*h]^=k; } }
        let mut stack: Vec<usize> = (0..total).filter(|&h| cnt[h]==1).collect();
        let mut order: Vec<(u64, usize)> = Vec::with_capacity(n as usize);
        while let Some(h) = stack.pop() {
            if cnt[h] != 1 { continue }
            let k = xr[h]; order.push((k, h));
            for &g in hs(k).iter() { cnt[g]-=1; xr[g]^=k; if cnt[g]==1 { stack.push(g) } }
        }
        eprintln!("primes {:?} peeled {}/{}", ps, order.len(), n);
        if order.len() as u64 != n { base = base * 101 / 100; continue }
        // map key -> value
        let mut map = std::collections::HashMap::with_capacity(n as usize);
        for (i,&k) in keys.iter().enumerate() { map.insert(k, vals[i]); }
        let mut assign = vec![0u8; total]; let mut value = vec![0u16; total];
        for &(k, h) in order.iter().rev() {
            let v = hs(k); let i = v.iter().position(|&x| x==h).unwrap();
            let s: u32 = v.iter().filter(|&&x| x!=h).map(|&x| assign[x] as u32).sum();
            assign[h] = ((i as u32 + 3*3 - s % 3) % 3) as u8;
            value[h] = map[&k];
        }
        // verify
        for (j,&k) in keys.iter().enumerate() {
            let v = hs(k); let s: u32 = v.iter().map(|&x| assign[x] as u32).sum();
            assert_eq!(value[v[(s%3) as usize]], vals[j]);
        }
        let out = io::stdout(); let mut w = BufWriter::new(out.lock());
        for p in ps.iter() { w.write_all(&(*p as u32).to_le_bytes()).unwrap(); }
        for h in 0..total { let x = value[h]*3 + assign[h] as u16; w.write_all(&x.to_le_bytes()).unwrap(); }
        eprintln!("done slots {}", total);
        break;
    }
}
