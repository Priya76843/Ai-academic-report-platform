"""Asset upload and retrieval service."""

import uuid
from datetime import UTC, datetime, timedelta

from PIL import UnidentifiedImageError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictError, NotFoundError, ValidationFailedError
from app.modules.assets.enums import AssetStatus, AssetType
from app.modules.assets.models import Asset
from app.modules.assets.schemas import AssetCreate
from app.modules.projects.models import Project
from app.modules.storage import get_storage
from app.modules.storage.adapter import asset_key

UPLOAD_EXPIRY_SECONDS = 900
DOWNLOAD_EXPIRY_SECONDS = 900
MAX_LOGO_SIZE_BYTES = 10 * 1024 * 1024

SUPPORTED_LOGO_TYPES = {
    "image/png": "png",
    "image/jpeg": "jpg",
}


def create_asset(
    db: Session,
    *,
    project: Project,
    data: AssetCreate,
) -> tuple[Asset, dict]:
    if data.asset_type != AssetType.LOGO:
        raise ValidationFailedError(
            "Unsupported asset type.",
            code="UNSUPPORTED_TYPE",
        )

    if data.size_bytes > MAX_LOGO_SIZE_BYTES:
        raise ValidationFailedError(
            "Logo size must not exceed 10 MB.",
            code="ASSET_TOO_LARGE",
        )

    extension = SUPPORTED_LOGO_TYPES.get(data.mime_type.lower())
    if extension is None:
        raise ValidationFailedError(
            "Only PNG and JPEG logos are supported.",
            code="UNSUPPORTED_TYPE",
        )

    asset_id = uuid.uuid4()
    key = asset_key(project.id, asset_id, extension)

    asset = Asset(
        id=asset_id,
        project_id=project.id,
        asset_type=data.asset_type.value,
        filename=data.filename,
        mime_type=data.mime_type.lower(),
        size_bytes=data.size_bytes,
        storage_key=key,
        status=AssetStatus.PENDING.value,
    )

    db.add(asset)
    db.commit()
    db.refresh(asset)

    upload = get_storage().presign_put(
        key,
        content_type=asset.mime_type,
        size=asset.size_bytes,
        expires_s=UPLOAD_EXPIRY_SECONDS,
    )

    return asset, {
        "url": upload.url,
        "method": upload.method,
        "headers": upload.headers,
        "expires_at": datetime.now(UTC) + timedelta(seconds=upload.expires_in),
    }


def complete_asset(
    db: Session,
    *,
    project: Project,
    asset_id: uuid.UUID,
) -> Asset:
    asset = db.execute(
        select(Asset).where(
            Asset.id == asset_id,
            Asset.project_id == project.id,
        )
    ).scalar_one_or_none()

    if asset is None:
        raise NotFoundError("Asset not found.")

    if asset.status == AssetStatus.READY.value:
        return asset

    storage = get_storage()
    object_info = storage.head(asset.storage_key)

    if object_info is None:
        raise ConflictError(
            "Uploaded object was not found.",
            code="OBJECT_NOT_FOUND",
        )

    if object_info.size != asset.size_bytes:
        raise ConflictError(
            "Uploaded file size does not match the declared size.",
            code="SIZE_MISMATCH",
        )

    try:
        dimensions = storage.image_dimensions(asset.storage_key)
    except (UnidentifiedImageError, OSError):
        raise ValidationFailedError(
            "Uploaded file is not a valid image.",
            code="UNSUPPORTED_TYPE",
        ) from None

    if dimensions is None:
        raise ConflictError(
            "Uploaded object was not found.",
            code="OBJECT_NOT_FOUND",
        )

    width, height, image_format = dimensions

    if image_format not in {"PNG", "JPEG"}:
        raise ValidationFailedError(
            "Only PNG and JPEG images are supported.",
            code="UNSUPPORTED_TYPE",
        )

    if width < 300 or height < 300:
        raise ValidationFailedError(
            "Logo dimensions must be at least 300x300 pixels.",
            code="IMAGE_TOO_SMALL",
        )

    asset.width = width
    asset.height = height
    asset.status = AssetStatus.READY.value

    db.add(asset)
    db.commit()
    db.refresh(asset)

    return asset


def get_asset_url(
    db: Session,
    *,
    asset_id: uuid.UUID,
    user_id: uuid.UUID,
) -> dict:
    from app.modules.organizations.models import OrganizationMember

    asset = db.execute(
        select(Asset)
        .join(Project, Project.id == Asset.project_id)
        .join(
            OrganizationMember,
            OrganizationMember.organization_id == Project.organization_id,
        )
        .where(
            Asset.id == asset_id,
            Asset.status == AssetStatus.READY.value,
            OrganizationMember.user_id == user_id,
            Project.deleted_at.is_(None),
        )
    ).scalar_one_or_none()

    if asset is None:
        raise NotFoundError("Asset not found.")

    url = get_storage().presign_get(
        asset.storage_key,
        expires_s=DOWNLOAD_EXPIRY_SECONDS,
    )

    return {
        "url": url,
        "expires_at": datetime.now(UTC) + timedelta(seconds=DOWNLOAD_EXPIRY_SECONDS),
    }
