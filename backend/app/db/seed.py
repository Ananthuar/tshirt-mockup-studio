"""Repeatable, non-destructive garment catalog seed for prototype size M calibration."""

from __future__ import annotations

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

# Clearly labeled provisional size M calibration for software prototyping only.
# Estimated physical dimensions are unverified for physical manufacturing.
PROVISIONAL_SIZE_M_SURFACE_CONFIG: dict[str, Any] = {
    "calibration_status": "provisional",
    "provisional_notice": (
        "Estimated size M prototype calibration for software prototyping only; "
        "unverified for physical manufacturing."
    ),
    "garment_reference": {
        "size": "M",
        "chest_width_cm": 51.0,
        "body_length_cm": 72.0,
        "sleeve_length_cm": 21.0,
    },
    "print_validation": {
        "low_resolution_dpi_threshold": 150.0,
        "recommended_dpi_threshold": 300.0,
        "threshold_status": "provisional",
    },
    "surfaces": {
        "front": {
            "label": "Front",
            "printable_width_cm": 30.0,
            "printable_height_cm": 40.0,
            "reference_point": {
                "name": "collar",
                "label": "Below Front Collar",
                "origin_offset_y_cm": 7.0,
                "center_x_cm": 15.0,
            },
        },
        "back": {
            "label": "Back",
            "printable_width_cm": 30.0,
            "printable_height_cm": 40.0,
            "reference_point": {
                "name": "collar",
                "label": "Below Back Collar",
                "origin_offset_y_cm": 6.0,
                "center_x_cm": 15.0,
            },
        },
        "left_sleeve": {
            "label": "Left Sleeve",
            "printable_width_cm": 10.0,
            "printable_height_cm": 10.0,
            "reference_point": {
                "name": "shoulder_seam",
                "label": "Below Shoulder Seam",
                "origin_offset_y_cm": 5.0,
                "center_x_cm": 5.0,
            },
        },
        "right_sleeve": {
            "label": "Right Sleeve",
            "printable_width_cm": 10.0,
            "printable_height_cm": 10.0,
            "reference_point": {
                "name": "shoulder_seam",
                "label": "Below Shoulder Seam",
                "origin_offset_y_cm": 5.0,
                "center_x_cm": 5.0,
            },
        },
    },
}


def seed_default_garment(db: Session) -> tuple[Garment, bool]:
    """Idempotently ensure the provisional size M T-shirt garment exists without overwriting."""
    existing = db.execute(
        select(Garment).where(
            Garment.name == DEFAULT_GARMENT_NAME,
            Garment.size == DEFAULT_GARMENT_SIZE,
            Garment.calibration_version == DEFAULT_CALIBRATION_VERSION,
        )
    ).scalar_one_or_none()
    if existing is not None:
        return existing, False

    garment = Garment(
        name=DEFAULT_GARMENT_NAME,
        size=DEFAULT_GARMENT_SIZE,
        calibration_version=DEFAULT_CALIBRATION_VERSION,
        model_url=DEFAULT_MODEL_URL,
        surface_config=PROVISIONAL_SIZE_M_SURFACE_CONFIG,
    )
    db.add(garment)
    db.commit()
    db.refresh(garment)
    return garment, True


def main() -> int:
    settings = get_settings()
    engine = create_db_engine(
        settings.get_database_url(),
        settings=settings,
        use_null_pool=True,
    )
    try:
        with Session(engine) as session:
            garment, created = seed_default_garment(session)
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
