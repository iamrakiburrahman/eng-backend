import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { SearchService } from "./search.service";

const searchPlayersAndTeams = catchAsync(
  async (req: Request, res: Response) => {
    const result = await SearchService.searchPlayersAndTeamsFromDB(req.query);

    sendResponse(res, {
      success: true,
      statusCode: StatusCodes.OK,
      message: "Search results retrieved successfully",
      data: result,
    });
  }
);

export const SearchController = {
  searchPlayersAndTeams,
};
