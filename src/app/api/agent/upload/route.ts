import { NextRequest, NextResponse } from "next/server";
import { uploadFile, uploadLargeFile } from "@/lib/storage/upload";
import { validateFile } from "@/lib/storage/validation";
import { verifyFileType } from "@/lib/storage/file-type";
import { randomUUID } from "crypto";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * File upload endpoint
 * Accepts multipart/form-data with a 'file' field
 * Validates file type and size
 * Checks the bytes match the claimed type, uploads to the object store, returns file metadata
 */
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file") as File;

    if (!file) {
      return NextResponse.json({ error: "No file provided", field: "file" }, { status: 400 });
    }

    // Validate file type and size
    const validationError = validateFile(file);
    if (validationError) {
      return NextResponse.json(
        {
          error: validationError.message,
          field: validationError.field,
        },
        { status: 400 },
      );
    }

    // Convert File to Buffer
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Check the bytes are what the browser claims (PNG/JPEG/PDF by signature, text as UTF-8
    // with no NUL byte). The verified type is what gets stored and served, never the claim.
    const check = verifyFileType(buffer, file.type, file.name);
    if (!check.ok) {
      return NextResponse.json(
        { error: check.message, field: "content", code: check.error },
        { status: 400 },
      );
    }
    const key = `${randomUUID()}.${check.ext}`;

    // Upload to the object store (use multipart for files > 5MB)
    // Pass original filename for Content-Disposition header
    const url =
      file.size > 5 * 1024 * 1024
        ? await uploadLargeFile(buffer, key, check.type, file.name)
        : await uploadFile(buffer, key, check.type, file.name);

    return NextResponse.json({
      success: true,
      url,
      key,
      name: file.name,
      type: check.type,
      size: file.size,
    });
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Upload failed",
        field: "server",
      },
      { status: 500 },
    );
  }
}
