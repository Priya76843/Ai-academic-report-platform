from uuid import UUID

from fastapi import APIRouter, status

from app.api.deps import CurrentUser, DbDep, OwnedProject
from app.modules.assets.schemas import (
    AssetCreate,
    AssetOut,
    AssetUploadOut,
    AssetUrlOut,
)
from app.modules.assets.service import (
    complete_asset,
    create_asset,
    get_asset_url,
)

router = APIRouter(tags=["assets"])


@router.post(
    "/projects/{project_id}/assets",
    status_code=status.HTTP_201_CREATED,
    response_model=AssetUploadOut,
)
def create_asset_endpoint(
    project: OwnedProject,
    data: AssetCreate,
    db: DbDep,
):
    asset, upload = create_asset(
        db,
        project=project,
        data=data,
    )

    return {
        "asset": asset,
        "upload": upload,
    }


@router.post(
    "/projects/{project_id}/assets/{asset_id}/complete",
    response_model=AssetOut,
)
def complete_asset_endpoint(
    project: OwnedProject,
    asset_id: UUID,
    db: DbDep,
):
    return complete_asset(
        db,
        project=project,
        asset_id=asset_id,
    )


@router.get(
    "/assets/{asset_id}/url",
    response_model=AssetUrlOut,
)
def get_asset_url_endpoint(
    asset_id: UUID,
    db: DbDep,
    user: CurrentUser,
):
    return get_asset_url(
        db,
        asset_id=asset_id,
        user_id=user.id,
    )
