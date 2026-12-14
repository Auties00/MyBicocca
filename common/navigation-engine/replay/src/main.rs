fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let result = navigation_replay::parse_args(&argv).and_then(|a| navigation_replay::run(&a));
    if let Err(e) = result {
        eprintln!("error: {e}");
        std::process::exit(1);
    }
}
