import { z } from "zod";

const updateStarRatingZodSchema = z.object({
  body: z
    .object({
      twoStarMin: z.number().int().min(1, "2-Star minimum coins must be at least 1"),
      threeStarMin: z.number().int().min(2, "3-Star minimum coins must be at least 2"),
      fourStarMin: z.number().int().min(3, "4-Star minimum coins must be at least 3"),
      fiveStarMin: z.number().int().min(4, "5-Star minimum coins must be at least 4"),
    })
    .refine((data) => data.twoStarMin < data.threeStarMin, {
      message: "3-Star minimum coins must be greater than 2-Star minimum coins",
      path: ["threeStarMin"],
    })
    .refine((data) => data.threeStarMin < data.fourStarMin, {
      message: "4-Star minimum coins must be greater than 3-Star minimum coins",
      path: ["fourStarMin"],
    })
    .refine((data) => data.fourStarMin < data.fiveStarMin, {
      message: "5-Star minimum coins must be greater than 4-Star minimum coins",
      path: ["fiveStarMin"],
    }),
});

export const StarRatingValidation = {
  updateStarRatingZodSchema,
};
