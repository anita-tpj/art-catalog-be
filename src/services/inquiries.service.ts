import { Prisma } from "@prisma/client";
import { ERROR_CODES } from "../constants/errorCodes";
import {
  BulkDeleteInquiriesDTO,
  BulkUpdateInquiriesDTO,
  CreateInquiryDTO,
  InquiryListQueryDTO,
  UpdateInquiryDTO,
} from "../dtos/inquiry.dto";
import prisma from "../prisma";
import { AppError } from "../utils/AppError";
import { sendInquiryNotificationEmail } from "./inquiryNotificationEmail.service";

export type InquiryQuery = InquiryListQueryDTO;

export type InquiryAccess = {
  artistId: number | null;
};

export type InquiryStats = {
  allCount: number;
  newCount: number;
  readCount: number;
  archivedCount: number;
};

export async function getAllInquiries(access: InquiryAccess) {
  return prisma.inquiry.findMany({
    where: access.artistId ? { artistId: access.artistId } : {},
    orderBy: { createdAt: "desc" },
  });
}

export async function getPaginatedInquiries(
  query: InquiryQuery,
  access: InquiryAccess,
) {
  const { page, pageSize, status, search, sort } = query;
  const skip = (page - 1) * pageSize;

  const where: Prisma.InquiryWhereInput = access.artistId
    ? { artistId: access.artistId }
    : {};

  if (status) {
    where.status = status;
  }

  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
      { message: { contains: search, mode: "insensitive" } },
      { artist: { name: { contains: search, mode: "insensitive" } } },
      { artwork: { title: { contains: search, mode: "insensitive" } } },
    ];
  }

  const orderBy: Prisma.InquiryOrderByWithRelationInput[] = [
    { createdAt: sort === "oldest" ? "asc" : "desc" },
    { id: sort === "oldest" ? "asc" : "desc" },
  ];

  const [items, total] = await Promise.all([
    prisma.inquiry.findMany({
      skip,
      take: pageSize,
      where,
      orderBy,
      include: {
        artist: { select: { id: true, name: true, slug: true } },
        artwork: { select: { id: true, title: true } },
      },
    }),
    prisma.inquiry.count({ where }),
  ]);

  return { items, total };
}

export async function getInquiryStats(
  access: InquiryAccess,
): Promise<InquiryStats> {
  const baseWhere: Prisma.InquiryWhereInput = access.artistId
    ? { artistId: access.artistId }
    : {};

  const [allCount, newCount, readCount, archivedCount] = await Promise.all([
    prisma.inquiry.count({
      where: baseWhere,
    }),
    prisma.inquiry.count({
      where: {
        ...baseWhere,
        status: "NEW",
      },
    }),
    prisma.inquiry.count({
      where: {
        ...baseWhere,
        status: "READ",
      },
    }),
    prisma.inquiry.count({
      where: {
        ...baseWhere,
        status: "ARCHIVED",
      },
    }),
  ]);

  return {
    allCount,
    newCount,
    readCount,
    archivedCount,
  };
}

export async function getInquiryById(id: number, access: InquiryAccess) {
  return prisma.inquiry.findFirst({
    where: {
      id,
      ...(access.artistId ? { artistId: access.artistId } : {}),
    },
    include: {
      artist: { select: { id: true, name: true, slug: true } },
      artwork: { select: { id: true, title: true } },
    },
  });
}

export async function createInquiry(data: CreateInquiryDTO) {
  let artistId: number | null = null;
  let artworkId: number | null = null;

  if (data.artworkId) {
    const artwork = await prisma.artwork.findFirst({
      where: {
        id: data.artworkId,
        status: "PUBLISHED",
        artist: {
          status: "PUBLISHED",
        },
      },
      select: {
        id: true,
        artistId: true,
      },
    });

    if (!artwork) {
      throw new AppError(ERROR_CODES.ARTWORK_NOT_FOUND, 404);
    }

    artworkId = artwork.id;

    // Artwork is authoritative.
    // Do not trust artistId sent by the browser when artworkId exists.
    artistId = artwork.artistId;
  } else if (data.artistId) {
    const artist = await prisma.artist.findFirst({
      where: {
        id: data.artistId,
        status: "PUBLISHED",
      },
      select: {
        id: true,
      },
    });

    if (!artist) {
      throw new AppError(ERROR_CODES.ARTIST_NOT_FOUND, 404);
    }

    artistId = artist.id;
  } else {
    throw new AppError(ERROR_CODES.INQUIRY_TARGET_REQUIRED, 400);
  }

  const inquiry = await prisma.inquiry.create({
    data: {
      name: data.name,
      email: data.email,
      message: data.message,
      artistId,
      artworkId,
    },
    include: {
      artist: { select: { id: true, name: true, slug: true } },
      artwork: { select: { id: true, title: true } },
    },
  });

  if (inquiry.artist) {
    const cmsAccounts = await prisma.adminUser.findMany({
      where: {
        artistId: inquiry.artist.id,
        isActive: true,
      },
      select: {
        email: true,
      },
    });

    for (const account of cmsAccounts) {
      try {
        await sendInquiryNotificationEmail({
          to: account.email,
          senderName: inquiry.name,
          artistName: inquiry.artist.name,
          inquiryId: inquiry.id,
          artworkTitle: inquiry.artwork?.title,
        });
      } catch (error) {
        console.error(
          `Failed to send inquiry notification to ${account.email}:`,
          error,
        );
      }
    }
  }

  return inquiry;
}

export async function updateInquiry(
  id: number,
  data: UpdateInquiryDTO,
  access: InquiryAccess,
) {
  const existing = await prisma.inquiry.findFirst({
    where: {
      id,
      ...(access.artistId ? { artistId: access.artistId } : {}),
    },
    select: {
      id: true,
    },
  });

  if (!existing) {
    throw new AppError(ERROR_CODES.INQUIRY_NOT_FOUND, 404);
  }

  return prisma.inquiry.update({
    where: { id },
    data: {
      status: data.status,
    },
    include: {
      artist: { select: { id: true, name: true, slug: true } },
      artwork: { select: { id: true, title: true } },
    },
  });
}

export async function deleteInquiry(id: number) {
  const result = await prisma.inquiry.deleteMany({
    where: { id },
  });

  return result.count > 0;
}

export async function bulkDeleteInquiries(data: BulkDeleteInquiriesDTO) {
  const result = await prisma.inquiry.deleteMany({
    where: {
      id: {
        in: data.ids,
      },
    },
  });

  return {
    deletedCount: result.count,
  };
}

export async function bulkUpdateInquiries(
  data: BulkUpdateInquiriesDTO,
  access: InquiryAccess,
) {
  const result = await prisma.inquiry.updateMany({
    where: {
      id: {
        in: data.ids,
      },
      ...(access.artistId !== null ? { artistId: access.artistId } : {}),
    },
    data: {
      status: data.status,
    },
  });

  return {
    updatedCount: result.count,
  };
}
