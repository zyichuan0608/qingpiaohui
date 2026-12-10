#!/usr/bin/env python3
"""Generate a multi-size Windows .ico matching the Style A vermilion seal logo."""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


def main() -> None:
    out_path = Path(__file__).resolve().parent / "app.ico"
    size = 256
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Outer vermilion rounded-square seal (#B8332A)
    margin = 10
    draw.rounded_rectangle(
        [(margin, margin), (size - margin, size - margin)],
        radius=24,
        fill=(184, 51, 42, 255),
    )

    # Inner warm paper hairline border (#FCFBF8)
    inner = 26
    draw.rounded_rectangle(
        [(inner, inner), (size - inner, size - inner)],
        radius=12,
        outline=(252, 251, 248, 220),
        width=6,
    )

    # Bold Chinese character "票"
    font_candidates = [
        r"C:\Windows\Fonts\msyhbd.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        r"C:\Windows\Fonts\msyh.ttc",
    ]
    font = None
    for fp in font_candidates:
        if Path(fp).exists():
            font = ImageFont.truetype(fp, 142)
            break
    if font is None:
        font = ImageFont.load_default()

    text = "票"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (size - tw) / 2 - bbox[0]
    ty = (size - th) / 2 - bbox[1] - 4
    draw.text((tx, ty), text, fill=(252, 251, 248, 255), font=font)

    img.save(
        out_path,
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print("Generated icon:", out_path)


if __name__ == "__main__":
    main()
