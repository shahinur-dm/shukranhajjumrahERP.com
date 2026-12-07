import { NextRequest, NextResponse } from "next/server";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { validateAgentDocumentInput } from "@/lib/travel/agent-documents";

export async function POST(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:agents.manage");
  if (error) return error;

  try {
    const contentType = req.headers.get("content-type") || "";
    let documentType: unknown;
    let documentSide: unknown;
    let fileName: unknown;
    let claimedMime: unknown;
    let rawBuffer: Buffer | undefined;
    let dataUrl: unknown;

    if (contentType.includes("multipart/form-data")) {
      const fd = await req.formData();
      const file = fd.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "missing_file", message: "Please select an identification file to upload." },
          { status: 400 },
        );
      }
      documentType = fd.get("documentType");
      documentSide = fd.get("documentSide");
      fileName = file.name;
      claimedMime = file.type;
      rawBuffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = await req.json();
      documentType = body.documentType;
      documentSide = body.documentSide;
      fileName = body.fileName;
      claimedMime = body.claimedMime;
      dataUrl = body.dataUrl;
    }

    const validated = await validateAgentDocumentInput({
      documentType,
      documentSide,
      fileName,
      claimedMime,
      rawBuffer,
      dataUrl,
    });

    return NextResponse.json({
      ok: true,
      message: "Identification document attached.",
      data: validated,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to validate identification file.";
    return NextResponse.json({ error: "invalid_document", message }, { status: 400 });
  }
}
