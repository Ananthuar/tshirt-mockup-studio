"""Repeatable, non-destructive garment catalog seed for provisional S–XXL prototype calibrations."""

from __future__ import annotations

import copy
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import create_db_engine
from app.models import Garment

DEFAULT_GARMENT_NAME = "Classic Crew-Neck T-Shirt"
DEFAULT_GARMENT_SIZE = "M"
DEFAULT_CALIBRATION_VERSION = 1
DEFAULT_MODEL_URL = "procedural://classic-crewneck-tshirt-m-v1"
GARMENT_SIZE_ORDER: tuple[str, ...] = ("S", "M", "L", "XL", "XXL")


def _build_provisional_surface_config(
    *,
    size: str,
    chest_width_cm: float,
    body_length_cm: float,
    shoulder_width_cm: float,
    sleeve_length_cm: float,
    sleeve_opening_width_cm: float,
    collar_width_cm: float,
    front_collar_dip_cm: float,
    back_collar_dip_cm: float,
    armhole_drop_cm: float,
    torso_print_w_cm: float,
    torso_print_h_cm: float,
    front_collar_offset_cm: float,
    back_collar_offset_cm: float,
    sleeve_print_w_cm: float,
    sleeve_print_h_cm: float,
    sleeve_shoulder_offset_cm: float,
) -> dict[str, Any]:
    """Build a clearly labeled provisional flat-garment calibration payload for software prototyping."""
    torso_center_x = round(torso_print_w_cm * 0.5, 2)
    sleeve_center_x = round(sleeve_print_w_cm * 0.5, 2)
    return {
        "calibration_status": "provisional",
        "provisional_notice": (
            f"Estimated size {size} flat-garment prototype calibration for software prototyping only; "
            "unverified for physical manufacturing."
        ),
        "garment_reference": {
            "size": size,
            "measurement_basis": "flat_garment",
            "chest_width_cm": chest_width_cm,
            "body_length_cm": body_length_cm,
            "shoulder_width_cm": shoulder_width_cm,
            "sleeve_length_cm": sleeve_length_cm,
            "sleeve_opening_width_cm": sleeve_opening_width_cm,
            "collar_width_cm": collar_width_cm,
            "front_collar_dip_cm": front_collar_dip_cm,
            "back_collar_dip_cm": back_collar_dip_cm,
            "armhole_drop_cm": armhole_drop_cm,
        },
        "print_validation": {
            "low_resolution_dpi_threshold": 150.0,
            "recommended_dpi_threshold": 300.0,
            "threshold_status": "provisional",
        },
        "surfaces": {
            "front": {
                "label": "Front",
                "printable_width_cm": torso_print_w_cm,
                "printable_height_cm": torso_print_h_cm,
                "reference_point": {
                    "name": "collar",
                    "label": "Below Front Collar",
                    "origin_offset_y_cm": front_collar_offset_cm,
                    "center_x_cm": torso_center_x,
                },
            },
            "back": {
                "label": "Back",
                "printable_width_cm": torso_print_w_cm,
                "printable_height_cm": torso_print_h_cm,
                "reference_point": {
                    "name": "collar",
                    "label": "Below Back Collar",
                    "origin_offset_y_cm": back_collar_offset_cm,
                    "center_x_cm": torso_center_x,
                },
            },
            "left_sleeve": {
                "label": "Left Sleeve",
                "printable_width_cm": sleeve_print_w_cm,
                "printable_height_cm": sleeve_print_h_cm,
                "reference_point": {
                    "name": "shoulder_seam",
                    "label": "Below Shoulder Seam",
                    "origin_offset_y_cm": sleeve_shoulder_offset_cm,
                    "center_x_cm": sleeve_center_x,
                },
            },
            "right_sleeve": {
                "label": "Right Sleeve",
                "printable_width_cm": sleeve_print_w_cm,
                "printable_height_cm": sleeve_print_h_cm,
                "reference_point": {
                    "name": "shoulder_seam",
                    "label": "Below Shoulder Seam",
                    "origin_offset_y_cm": sleeve_shoulder_offset_cm,
                    "center_x_cm": sleeve_center_x,
                },
            },
        },
    }


# Coherent provisional flat-garment size chart (S–XXL) for software prototyping only.
# Flat chest width is measured pit-to-pit laid flat (NOT body chest circumference).
# Size M preserves the approved v1 calibration (51x72x21 cm, 30x40 torso, 10x10 sleeves) verbatim.
PROVISIONAL_GARMENT_SPECS: dict[str, dict[str, Any]] = {
    "S": {
        "model_url": "procedural://classic-crewneck-tshirt-s-v1",
        "surface_config": _build_provisional_surface_config(
            size="S",
            chest_width_cm=48.0,
            body_length_cm=69.0,
            shoulder_width_cm=43.5,
            sleeve_length_cm=20.0,
            sleeve_opening_width_cm=16.5,
            collar_width_cm=17.0,
            front_collar_dip_cm=7.6,
            back_collar_dip_cm=2.1,
            armhole_drop_cm=22.0,
            torso_print_w_cm=28.0,
            torso_print_h_cm=38.0,
            front_collar_offset_cm=6.5,
            back_collar_offset_cm=5.5,
            sleeve_print_w_cm=9.5,
            sleeve_print_h_cm=9.5,
            sleeve_shoulder_offset_cm=4.5,
        ),
    },
    "M": {
        "model_url": DEFAULT_MODEL_URL,
        "surface_config": _build_provisional_surface_config(
            size="M",
            chest_width_cm=51.0,
            body_length_cm=72.0,
            shoulder_width_cm=46.0,
            sleeve_length_cm=21.0,
            sleeve_opening_width_cm=17.5,
            collar_width_cm=17.8,
            front_collar_dip_cm=8.0,
            back_collar_dip_cm=2.2,
            armhole_drop_cm=23.0,
            torso_print_w_cm=30.0,
            torso_print_h_cm=40.0,
            front_collar_offset_cm=7.0,
            back_collar_offset_cm=6.0,
            sleeve_print_w_cm=10.0,
            sleeve_print_h_cm=10.0,
            sleeve_shoulder_offset_cm=5.0,
        ),
    },
    "L": {
        "model_url": "procedural://classic-crewneck-tshirt-l-v1",
        "surface_config": _build_provisional_surface_config(
            size="L",
            chest_width_cm=54.0,
            body_length_cm=75.0,
            shoulder_width_cm=48.5,
            sleeve_length_cm=22.0,
            sleeve_opening_width_cm=18.5,
            collar_width_cm=18.6,
            front_collar_dip_cm=8.4,
            back_collar_dip_cm=2.3,
            armhole_drop_cm=24.0,
            torso_print_w_cm=32.0,
            torso_print_h_cm=42.0,
            front_collar_offset_cm=7.5,
            back_collar_offset_cm=6.5,
            sleeve_print_w_cm=10.5,
            sleeve_print_h_cm=10.5,
            sleeve_shoulder_offset_cm=5.5,
        ),
    },
    "XL": {
        "model_url": "procedural://classic-crewneck-tshirt-xl-v1",
        "surface_config": _build_provisional_surface_config(
            size="XL",
            chest_width_cm=57.0,
            body_length_cm=78.0,
            shoulder_width_cm=51.0,
            sleeve_length_cm=23.0,
            sleeve_opening_width_cm=19.5,
            collar_width_cm=19.4,
            front_collar_dip_cm=8.8,
            back_collar_dip_cm=2.4,
            armhole_drop_cm=25.0,
            torso_print_w_cm=34.0,
            torso_print_h_cm=44.0,
            front_collar_offset_cm=8.0,
            back_collar_offset_cm=7.0,
            sleeve_print_w_cm=11.0,
            sleeve_print_h_cm=11.0,
            sleeve_shoulder_offset_cm=5.8,
        ),
    },
    "XXL": {
        "model_url": "procedural://classic-crewneck-tshirt-xxl-v1",
        "surface_config": _build_provisional_surface_config(
            size="XXL",
            chest_width_cm=60.0,
            body_length_cm=81.0,
            shoulder_width_cm=53.5,
            sleeve_length_cm=24.0,
            sleeve_opening_width_cm=20.5,
            collar_width_cm=20.2,
            front_collar_dip_cm=9.2,
            back_collar_dip_cm=2.5,
            armhole_drop_cm=26.0,
            torso_print_w_cm=36.0,
            torso_print_h_cm=46.0,
            front_collar_offset_cm=8.5,
            back_collar_offset_cm=7.5,
            sleeve_print_w_cm=11.5,
            sleeve_print_h_cm=11.5,
            sleeve_shoulder_offset_cm=6.0,
        ),
    },
}

# Backwards-compatible alias referencing the Size M provisional calibration.
PROVISIONAL_SIZE_M_SURFACE_CONFIG: dict[str, Any] = PROVISIONAL_GARMENT_SPECS["M"][
    "surface_config"
]


def seed_garment_size(db: Session, size: str) -> tuple[Garment, bool]:
    """Idempotently ensure a provisional calibration record exists for `size` without overwriting."""
    spec = PROVISIONAL_GARMENT_SPECS[size]
    existing = db.execute(
        select(Garment).where(
            Garment.name == DEFAULT_GARMENT_NAME,
            Garment.size == size,
            Garment.calibration_version == DEFAULT_CALIBRATION_VERSION,
        )
    ).scalar_one_or_none()
    if existing is not None:
        return existing, False

    garment = Garment(
        name=DEFAULT_GARMENT_NAME,
        size=size,
        calibration_version=DEFAULT_CALIBRATION_VERSION,
        model_url=spec["model_url"],
        surface_config=copy.deepcopy(spec["surface_config"]),
    )
    db.add(garment)
    db.commit()
    db.refresh(garment)
    return garment, True


def seed_default_garment(db: Session) -> tuple[Garment, bool]:
    """Idempotently ensure the provisional size M T-shirt garment exists without overwriting."""
    return seed_garment_size(db, DEFAULT_GARMENT_SIZE)


def seed_default_garments(db: Session) -> list[tuple[Garment, bool]]:
    """Idempotently ensure all provisional S–XXL garment calibrations exist without overwriting."""
    results: list[tuple[Garment, bool]] = []
    for size in GARMENT_SIZE_ORDER:
        results.append(seed_garment_size(db, size))
    return results


def main() -> int:
    settings = get_settings()
    engine = create_db_engine(
        settings.get_database_url(),
        settings=settings,
        use_null_pool=True,
    )
    try:
        with Session(engine) as session:
            seeded = seed_default_garments(session)
            for garment, created in seeded:
                action = "Seeded" if created else "Preserved existing"
                print(
                    f"{action} garment: id={garment.id} name='{garment.name}' "
                    f"size={garment.size} v{garment.calibration_version}"
                )
    finally:
        engine.dispose()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
