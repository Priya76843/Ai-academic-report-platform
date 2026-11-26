from io import BytesIO

from PIL import Image

import app.modules.assets.service as asset_service
from app.modules.organizations.models import OrganizationMember
from app.modules.projects.models import Project
from app.modules.storage.fake import FakeStorage


def _organization_id(db, user):
    membership = db.query(OrganizationMember).filter_by(user_id=user.id, role="OWNER").one()
    return membership.organization_id


def _create_project(db, user):
    project = Project(
        user_id=user.id,
        organization_id=_organization_id(db, user),
        report_type="PROJECT_REPORT",
        title="Asset Test Project",
        topic="Testing asset uploads",
        status="DRAFT",
        details={},
    )
    db.add(project)
    db.flush()
    return project


def _image_bytes(width=400, height=400):
    buffer = BytesIO()
    Image.new("RGB", (width, height), color="white").save(
        buffer,
        format="PNG",
    )
    return buffer.getvalue()


def _install_fake_storage(monkeypatch):
    storage = FakeStorage()
    monkeypatch.setattr(asset_service, "get_storage", lambda: storage)
    return storage


def test_create_asset_returns_presigned_upload(signed_in, db, user, monkeypatch):
    storage = _install_fake_storage(monkeypatch)
    project = _create_project(db, user)

    response = signed_in.post(
        f"/api/v1/projects/{project.id}/assets",
        json={
            "asset_type": "LOGO",
            "filename": "college-logo.png",
            "mime_type": "image/png",
            "size_bytes": len(_image_bytes()),
        },
    )

    assert response.status_code == 201

    body = response.json()
    assert body["asset"]["status"] == "PENDING"
    assert body["asset"]["filename"] == "college-logo.png"
    assert body["upload"]["method"] == "PUT"
    assert body["upload"]["url"].startswith("fake://upload/")
    assert body["upload"]["headers"]["Content-Type"] == "image/png"
    assert len(storage.presigned) == 1


def test_complete_asset_marks_valid_logo_ready(signed_in, db, user, monkeypatch):
    storage = _install_fake_storage(monkeypatch)
    project = _create_project(db, user)
    image_data = _image_bytes(400, 350)

    create_response = signed_in.post(
        f"/api/v1/projects/{project.id}/assets",
        json={
            "asset_type": "LOGO",
            "filename": "logo.png",
            "mime_type": "image/png",
            "size_bytes": len(image_data),
        },
    )

    assert create_response.status_code == 201
    asset_id = create_response.json()["asset"]["id"]

    storage.put(storage.presigned[-1], image_data, "image/png")

    response = signed_in.post(f"/api/v1/projects/{project.id}/assets/{asset_id}/complete")

    assert response.status_code == 200
    assert response.json()["status"] == "READY"
    assert response.json()["width"] == 400
    assert response.json()["height"] == 350


def test_complete_asset_rejects_small_logo(signed_in, db, user, monkeypatch):
    storage = _install_fake_storage(monkeypatch)
    project = _create_project(db, user)
    image_data = _image_bytes(200, 200)

    create_response = signed_in.post(
        f"/api/v1/projects/{project.id}/assets",
        json={
            "asset_type": "LOGO",
            "filename": "small-logo.png",
            "mime_type": "image/png",
            "size_bytes": len(image_data),
        },
    )

    asset_id = create_response.json()["asset"]["id"]
    storage.put(storage.presigned[-1], image_data, "image/png")

    response = signed_in.post(f"/api/v1/projects/{project.id}/assets/{asset_id}/complete")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "IMAGE_TOO_SMALL"


def test_complete_asset_returns_conflict_when_object_missing(signed_in, db, user, monkeypatch):
    _install_fake_storage(monkeypatch)
    project = _create_project(db, user)

    create_response = signed_in.post(
        f"/api/v1/projects/{project.id}/assets",
        json={
            "asset_type": "LOGO",
            "filename": "missing-logo.png",
            "mime_type": "image/png",
            "size_bytes": 1000,
        },
    )

    asset_id = create_response.json()["asset"]["id"]

    response = signed_in.post(f"/api/v1/projects/{project.id}/assets/{asset_id}/complete")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "OBJECT_NOT_FOUND"


def test_asset_url_returns_404_for_non_member(signed_in, db, other_user, monkeypatch):
    _install_fake_storage(monkeypatch)
    project = _create_project(db, other_user)

    from app.modules.assets.enums import AssetStatus, AssetType
    from app.modules.assets.models import Asset

    asset = Asset(
        project_id=project.id,
        asset_type=AssetType.LOGO.value,
        filename="private-logo.png",
        mime_type="image/png",
        size_bytes=1000,
        storage_key="projects/private/logo.png",
        status=AssetStatus.READY.value,
        width=400,
        height=400,
    )
    db.add(asset)
    db.flush()

    response = signed_in.get(f"/api/v1/assets/{asset.id}/url")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_project_logo_requires_ready_asset_and_can_be_cleared(signed_in, db, user):
    from app.modules.assets.enums import AssetStatus, AssetType
    from app.modules.assets.models import Asset

    project = _create_project(db, user)

    asset = Asset(
        project_id=project.id,
        asset_type=AssetType.LOGO.value,
        filename="logo.png",
        mime_type="image/png",
        size_bytes=1000,
        storage_key="projects/test/assets/pending-logo.png",
        status=AssetStatus.PENDING.value,
    )
    db.add(asset)
    db.flush()

    # A PENDING asset must not be assigned as the project logo.
    response = signed_in.patch(
        f"/api/v1/projects/{project.id}",
        json={"logo_asset_id": str(asset.id)},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "ASSET_NOT_READY"

    # A READY logo belonging to this project can be assigned.
    asset.status = AssetStatus.READY.value
    asset.width = 400
    asset.height = 400
    db.flush()

    response = signed_in.patch(
        f"/api/v1/projects/{project.id}",
        json={"logo_asset_id": str(asset.id)},
    )
    assert response.status_code == 200
    assert response.json()["logo_asset_id"] == str(asset.id)

    # Null clears the assigned logo.
    response = signed_in.patch(
        f"/api/v1/projects/{project.id}",
        json={"logo_asset_id": None},
    )
    assert response.status_code == 200
    assert response.json()["logo_asset_id"] is None


def test_project_rejects_logo_from_another_project(signed_in, db, user):
    from app.modules.assets.enums import AssetStatus, AssetType
    from app.modules.assets.models import Asset

    project = _create_project(db, user)
    another_project = _create_project(db, user)

    asset = Asset(
        project_id=another_project.id,
        asset_type=AssetType.LOGO.value,
        filename="other-logo.png",
        mime_type="image/png",
        size_bytes=1000,
        storage_key="projects/test/assets/other-logo.png",
        status=AssetStatus.READY.value,
        width=400,
        height=400,
    )
    db.add(asset)
    db.flush()

    response = signed_in.patch(
        f"/api/v1/projects/{project.id}",
        json={"logo_asset_id": str(asset.id)},
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "ASSET_NOT_READY"


def test_complete_asset_rejects_corrupted_image(signed_in, db, user, monkeypatch):
    storage = _install_fake_storage(monkeypatch)
    project = _create_project(db, user)
    invalid_data = b"this-is-not-a-valid-image"

    create_response = signed_in.post(
        f"/api/v1/projects/{project.id}/assets",
        json={
            "asset_type": "LOGO",
            "filename": "corrupted-logo.png",
            "mime_type": "image/png",
            "size_bytes": len(invalid_data),
        },
    )

    assert create_response.status_code == 201
    asset_id = create_response.json()["asset"]["id"]

    storage.put(storage.presigned[-1], invalid_data, "image/png")

    response = signed_in.post(f"/api/v1/projects/{project.id}/assets/{asset_id}/complete")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "UNSUPPORTED_TYPE"


def test_asset_url_returns_signed_url_for_ready_asset(signed_in, db, user, monkeypatch):
    storage = _install_fake_storage(monkeypatch)
    project = _create_project(db, user)
    image_data = _image_bytes()

    create_response = signed_in.post(
        f"/api/v1/projects/{project.id}/assets",
        json={
            "asset_type": "LOGO",
            "filename": "logo.png",
            "mime_type": "image/png",
            "size_bytes": len(image_data),
        },
    )

    assert create_response.status_code == 201
    asset_id = create_response.json()["asset"]["id"]

    storage.put(storage.presigned[-1], image_data, "image/png")

    complete_response = signed_in.post(f"/api/v1/projects/{project.id}/assets/{asset_id}/complete")
    assert complete_response.status_code == 200
    assert complete_response.json()["status"] == "READY"

    response = signed_in.get(f"/api/v1/assets/{asset_id}/url")

    assert response.status_code == 200
    assert response.json()["url"]
    assert response.json()["expires_at"]


def test_create_asset_rejects_logo_larger_than_10_mb(signed_in, db, user, monkeypatch):
    storage = _install_fake_storage(monkeypatch)
    project = _create_project(db, user)

    response = signed_in.post(
        f"/api/v1/projects/{project.id}/assets",
        json={
            "asset_type": "LOGO",
            "filename": "large-logo.png",
            "mime_type": "image/png",
            "size_bytes": 10 * 1024 * 1024 + 1,
        },
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "ASSET_TOO_LARGE"
    assert len(storage.presigned) == 0


def test_complete_asset_rejects_size_mismatch_before_reading_image(signed_in, db, user, monkeypatch):
    storage = _install_fake_storage(monkeypatch)
    project = _create_project(db, user)

    declared_size = 1000

    create_response = signed_in.post(
        f"/api/v1/projects/{project.id}/assets",
        json={
            "asset_type": "LOGO",
            "filename": "logo.png",
            "mime_type": "image/png",
            "size_bytes": declared_size,
        },
    )

    assert create_response.status_code == 201
    asset_id = create_response.json()["asset"]["id"]

    # Actual object is smaller than the declared size.
    storage.put(storage.presigned[-1], b"short", "image/png")

    def fail_if_image_is_read(_key):
        raise AssertionError("Image must not be read before size verification")

    monkeypatch.setattr(storage, "image_dimensions", fail_if_image_is_read)

    response = signed_in.post(f"/api/v1/projects/{project.id}/assets/{asset_id}/complete")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "SIZE_MISMATCH"


def test_complete_asset_rejects_gif_declared_as_png(signed_in, db, user, monkeypatch):
    storage = _install_fake_storage(monkeypatch)
    project = _create_project(db, user)

    buffer = BytesIO()
    Image.new("RGB", (400, 400), color="white").save(buffer, format="GIF")
    gif_data = buffer.getvalue()

    create_response = signed_in.post(
        f"/api/v1/projects/{project.id}/assets",
        json={
            "asset_type": "LOGO",
            "filename": "fake-png.png",
            "mime_type": "image/png",
            "size_bytes": len(gif_data),
        },
    )

    assert create_response.status_code == 201
    asset_id = create_response.json()["asset"]["id"]

    storage.put(storage.presigned[-1], gif_data, "image/png")

    response = signed_in.post(f"/api/v1/projects/{project.id}/assets/{asset_id}/complete")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "UNSUPPORTED_TYPE"
