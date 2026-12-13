"""SQLAlchemy DeclarativeBase with project-standard constraint naming conventions."""

from sqlalchemy import MetaData
from sqlalchemy.orm import DeclarativeBase

# Aligned with docs/DEVELOPMENT_RULES.md §6.1: pk_, fk_, uq_, ck_, idx_.
NAMING_CONVENTION: dict[str, str] = {
    "ix": "idx_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_N_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """Shared ORM declarative base for all PostgreSQL models."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)
