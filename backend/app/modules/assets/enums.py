from enum import StrEnum


class AssetType(StrEnum):
    LOGO = "LOGO"


class AssetStatus(StrEnum):
    PENDING = "PENDING"
    READY = "READY"
