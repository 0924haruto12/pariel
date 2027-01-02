//! 技術ノート02に載せる丸めの例。期待値は Python 3 の round() の結果。

/// 掛けて丸めて割る。端数がちょうど半分なら0から遠いほうへ丸める。
fn scale_and_round(value: f64, digits: i32) -> f64 {
    let factor = 10f64.powi(digits);
    (value * factor).round() / factor
}

/// Python の round(value, digits) と同じ値を返す。
/// 10進文字列への変換時に2進浮動小数点数を正確に展開し、ちょうど半分なら偶数へ丸める。
fn round_like_python(value: f64, digits: usize) -> f64 {
    format!("{value:.digits$}").parse().unwrap_or(value)
}

#[test]
fn rounding_matches_python() {
    let cases = [
        (0.125, 2, 0.12, 0.13),
        (0.0625, 3, 0.062, 0.063),
        (2.675, 2, 2.67, 2.68),
        (1.005, 2, 1.0, 1.0),
        (14.25, 1, 14.2, 14.3),
        (14.35, 1, 14.3, 14.4),
    ];
    for (value, digits, python, scaled) in cases {
        assert_eq!(round_like_python(value, digits), python, "{value}");
        assert_eq!(scale_and_round(value, digits as i32), scaled, "{value}");
    }
}
