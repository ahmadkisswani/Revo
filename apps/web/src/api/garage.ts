import type { Car, CarInput, UpdateCarInput, VinDetails } from "@revo/contracts";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE, type ApiProblem } from "@revo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, api } from "./client";

export const MY_CARS_KEY = ["garage", "me"] as const;
const carKey = (id: string) => ["garage", "car", id] as const;

export function useMyCars() {
  return useQuery({ queryKey: MY_CARS_KEY, queryFn: () => api<Car[]>("GET", "/garage/me") });
}

/** Someone else's garage (their profile page). */
export function usePersonCars(accountId: string) {
  return useQuery({
    queryKey: ["garage", "person", accountId],
    queryFn: () => api<Car[]>("GET", `/garage/people/${accountId}`),
  });
}

export function useCar(id: string) {
  return useQuery({ queryKey: carKey(id), queryFn: () => api<Car>("GET", `/garage/cars/${id}`) });
}

export function useAddCar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CarInput) => api<Car>("POST", "/garage/cars", input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: MY_CARS_KEY }),
  });
}

export function useUpdateCar(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateCarInput) => api<Car>("PATCH", `/garage/cars/${id}`, input),
    onSuccess: (car) => {
      queryClient.setQueryData(carKey(id), car);
      queryClient.invalidateQueries({ queryKey: MY_CARS_KEY });
    },
  });
}

export function useRemoveCar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>("DELETE", `/garage/cars/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: MY_CARS_KEY }),
  });
}

/** The body is the image itself; the app resizes it and removes location data first. */
export async function uploadCarPhoto(carId: string, photo: Blob): Promise<Car> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/garage/cars/${carId}/photo`, {
      method: "PUT",
      credentials: "same-origin",
      headers: { [CLIENT_HEADER]: CLIENT_HEADER_VALUE, "Content-Type": photo.type || "image/jpeg" },
      body: photo,
    });
  } catch {
    throw new ApiRequestError({ type: "about:blank", title: "No connection", status: 0, code: "internal" });
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiRequestError(data as ApiProblem);
  return data as Car;
}

export function lookUpVin(vin: string) {
  return api<VinDetails>("GET", `/garage/vin/${encodeURIComponent(vin.trim())}`);
}
