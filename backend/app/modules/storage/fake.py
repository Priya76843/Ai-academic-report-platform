"""In-memory storage for unit tests. `put()` simulates the browser's PUT."""

from io import BytesIO

from PIL import Image, UnidentifiedImageError

from app.modules.storage.adapter import ObjectInfo, PresignedUpload


class FakeStorage:
    def __init__(self) -> None:
        self.objects: dict[str, tuple[bytes, str]] = {}
        self.presigned: list[str] = []

    def presign_put(self, key: str, *, content_type: str, size: int, expires_s: int) -> PresignedUpload:
        self.presigned.append(key)
        return PresignedUpload(
            url=f"fake://upload/{key}", method="PUT", headers={"Content-Type": content_type}, expires_in=expires_s
        )

    def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> None:
        self.objects[key] = (data, content_type)

    def presign_get(self, key: str, *, expires_s: int, filename: str | None = None) -> str:
        return f"fake://download/{key}?expires={expires_s}"

    def head(self, key: str) -> ObjectInfo | None:
        if key not in self.objects:
            return None
        data, ct = self.objects[key]
        return ObjectInfo(key=key, size=len(data), content_type=ct)

    def image_dimensions(self, key: str) -> tuple[int, int, str] | None:
        if key not in self.objects:
            return None

        data, _ = self.objects[key]

        with Image.open(BytesIO(data)) as image:
            image_format = image.format
            if image_format is None:
                raise UnidentifiedImageError("Unable to determine image format.")
            image.verify()

        with Image.open(BytesIO(data)) as image:
            return image.width, image.height, image_format

    def delete(self, key: str) -> None:
        self.objects.pop(key, None)
