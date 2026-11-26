import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.modules.assets.enums import AssetStatus, AssetType


class AssetCreate(BaseModel):
    asset_type: AssetType
    filename: str = Field(min_length=1, max_length=255)
    mime_type: str = Field(min_length=1, max_length=100)
    size_bytes: int = Field(gt=0)


class AssetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    asset_type: AssetType
    filename: str
    mime_type: str
    size_bytes: int
    width: int | None
    height: int | None
    status: AssetStatus
    created_at: datetime


class PresignedUploadOut(BaseModel):
    url: str
    method: str
    headers: dict[str, str]
    expires_at: datetime


class AssetUploadOut(BaseModel):
    asset: AssetOut
    upload: PresignedUploadOut


class AssetUrlOut(BaseModel):
    url: str
    expires_at: datetime
